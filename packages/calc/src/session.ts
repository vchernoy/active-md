import { constant } from './builtins.js';
import { Budget, checkInputValue, evaluate, evaluateDefinition, evaluateExpr, evaluationProgram } from './evaluate.js';
import { parseExpression } from './parser.js';
import { DEFAULT_LIMITS, type Diagnostic, type Limits, type NameResult, type Program, type Result } from './types.js';

export type Session = {
  readonly program: Program;
  /**
   * Current result of a document name or built-in constant, or undefined if unknown. A
   * record-valued name gives `{ kind: 'record', fields }` (#333); read its fields by their dotted
   * names (`student.age`).
   */
  get(name: string): NameResult | undefined;
  /** Current value of every input. */
  inputValues(): ReadonlyMap<string, number>;
  /** Set an input. Returns an error message (and changes nothing) if the value is rejected. */
  set(name: string, value: number): string | undefined;
  /** Put every input back to its default. */
  reset(): void;
  /** Called with the names whose result changed, after each set/reset. Returns an unsubscribe function. */
  subscribe(listener: (changed: ReadonlySet<string>) => void): () => void;
  /** Compile a binding expression. Scoped constants shadow program names in this expression only. */
  compile(text: string, id?: string, constants?: ReadonlyMap<string, number>): CompiledExpression;
};

export type CompiledExpression = {
  readonly deps: ReadonlySet<string>;
  /** Names used before simplification, excluding scoped and built-in constants. */
  readonly sourceDeps: ReadonlySet<string>;
  /** Proven successful value for every supported input, not merely the default. */
  readonly constant?: number;
  readonly diagnostics: readonly Diagnostic[];
  /** Evaluate against the session's current results. */
  evaluate(): Result;
};

const same = (a: Result | undefined, b: Result | undefined): boolean =>
  a?.kind === b?.kind && (a?.kind === 'value' ? Object.is(a.value, (b as typeof a).value) : a?.kind !== 'error' || a.message === (b as typeof a).message);

/** A live evaluation of a program: inputs can change, and only affected names are recomputed. */
export function createSession(program: Program, limits: Limits = DEFAULT_LIMITS): Session {
  program = evaluationProgram(program, limits);
  const values = new Map<string, number>(program.inputs.map(i => [i.name, i.default]));
  const results = evaluate(program, values, limits);
  const listeners = new Set<(changed: ReadonlySet<string>) => void>();

  // Definitions are in a valid order: each reads only earlier ones. A pass recomputes a definition
  // when its input changed or a definition it reads changed, in document order. It visits only
  // those (#371): the later definitions that read each definition are listed once, so a change
  // costs what it reaches, not the length of the program.
  const defs = program.definitions;
  const indexOf = new Map<string, number>();
  defs.forEach((d, i) => indexOf.set(d.name, i));
  const readers: number[][] = defs.map(() => []);
  defs.forEach((d, i) => {
    for (const dep of d.deps) {
      const j = indexOf.get(dep);
      if (j !== undefined && j < i) readers[j]!.push(i);
    }
  });
  // Marks a definition queued in the current pass, so each is queued once without clearing an array per pass.
  const queued = new Uint32Array(defs.length);
  let pass = 0;
  const recompute = (dirty: ReadonlySet<string>): void => {
    const changed = new Set<string>();
    const budget = new Budget(limits.maxSteps, limits.maxDepth * 5);
    pass++;
    const heap: number[] = [];
    const queue = (i: number): void => {
      if (queued[i] === pass) return;
      queued[i] = pass;
      heap.push(i);
      for (let k = heap.length - 1; k > 0;) {
        const parent = (k - 1) >> 1;
        const up = heap[parent]!;
        if (up <= i) break;
        heap[k] = up;
        heap[parent] = i;
        k = parent;
      }
    };
    const next = (): number => {
      const top = heap[0]!;
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let k = 0; ;) {
          const l = 2 * k + 1, r = l + 1;
          let m = k;
          if (l < heap.length && heap[l]! < heap[m]!) m = l;
          if (r < heap.length && heap[r]! < heap[m]!) m = r;
          if (m === k) break;
          const down = heap[m]!;
          heap[m] = heap[k]!;
          heap[k] = down;
          k = m;
        }
      }
      return top;
    };
    for (const name of dirty) { const i = indexOf.get(name); if (i !== undefined) queue(i); }
    while (heap.length) {
      const i = next();
      const def = defs[i]!;
      const r = evaluateDefinition(program, def.name, results, values, budget);
      if (!same(r, results.get(def.name))) {
        changed.add(def.name);
        for (const j of readers[i]!) queue(j);
      }
      results.set(def.name, r);
    }
    if (changed.size) for (const l of [...listeners]) l(changed);
  };

  const lookup = (name: string): Result | undefined => {
    const value = !program.names.has(name) ? constant(name) : undefined;
    return results.get(name) ?? (value === undefined ? undefined : { kind: 'value', value });
  };
  // A record's fields come from its source, so its entry never changes (and is never in a change set).
  const records = new Map<string, NameResult>();
  // Shared by every get: frozen, so a host can't change what later calls return.
  for (const [name, shape] of program.records ?? []) records.set(name, Object.freeze({ kind: 'record', fields: Object.freeze([...shape.keys()]) }));
  return {
    program,
    get: name => lookup(name) ?? records.get(name),
    inputValues: () => new Map(values),
    set(name, value) {
      const problem = checkInputValue(program, name, value);
      if (problem) return problem;
      if (Object.is(values.get(name), value)) return undefined;
      values.set(name, value);
      recompute(new Set([name]));
      return undefined;
    },
    reset() {
      const dirty = new Set<string>();
      for (const i of program.inputs) if (!Object.is(values.get(i.name), i.default)) { values.set(i.name, i.default); dirty.add(i.name); }
      if (dirty.size) recompute(dirty);
    },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    compile(text, id, constants) {
      const c = parseExpression(program, text, id, limits, constants);
      const original = c.expr?.source ?? c.expr;
      return {
        deps: c.deps,
        sourceDeps: c.sourceDeps,
        // A constant only if the source fits the host's step and nesting limits (#275) and reads no failed name.
        ...(c.expr?.kind === 'num' && (c.expr.sourceCost ?? 1) <= limits.maxSteps && (c.expr.sourceDepth ?? 0) <= limits.maxDepth * 5
          && !c.expr.guards?.some(name => lookup(name)?.kind === 'error') ? { constant: c.expr.value } : {}),
        diagnostics: c.diagnostics,
        evaluate: () => c.expr
          // A bare name shows that name's own result, including its error message.
          ? original?.kind === 'ref' ? lookup(original.name) ?? { kind: 'error', message: `unknown name "${original.name}"` }
          : evaluateExpr(c.expr, n => results.get(n), new Budget(limits.maxSteps, limits.maxDepth * 5))
          : { kind: 'error', message: c.diagnostics[0]?.message ?? 'invalid expression', ...(c.diagnostics[0] ? { span: c.diagnostics[0].span } : {}) },
      };
    },
  };
}
