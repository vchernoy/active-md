import { constant } from './builtins.js';
import { Budget, checkInputValue, evaluate, evaluateArray, evaluateDefinition, evaluateExpr, evaluateRows, evaluationProgram, type RowsResult } from './evaluate.js';
import { parseExpression, parseRowExpression } from './parser.js';
import { fieldList, sameShape } from './records.js';
import { DEFAULT_LIMITS, type Diagnostic, type Limits, type NameResult, type Program, type Result, type Shape } from './types.js';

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
  /**
   * Compile a row generator (#365): `from` gives the first row (a number or a record), `next` the
   * row after `row`, `until` the stop condition over `row`, and `cells` the numbers read from each
   * shown row. Inside `next`, `until` and `cells`, `row` is the current row; it shadows a document
   * name `row`, and block locals shadow it. `from` can't read it.
   */
  compileRows(spec: RowsSpec): CompiledRows;
};

/** The expressions of a row generator (#365), as written in a document. */
export type RowsSpec = { from: string; next: string; until?: string; cells: readonly string[] };
/** Which expression of a generator a problem is in: `from`, `next`, `until`, or a cell by its index. */
export type RowsPart = 'from' | 'next' | 'until' | number;

export type CompiledRows = {
  /** Every document name the generator can read. */
  readonly deps: ReadonlySet<string>;
  /** Compile problems, at most one per expression, in the order from, next, until, cells. */
  readonly problems: readonly { part: RowsPart; diagnostic: Diagnostic }[];
  /**
   * Generate up to `max` rows against the session's current results and evaluate the cells of the
   * rows `every` shows (every Nth, and always the last). One step budget covers the whole chain.
   * A problem in `from`, `next` or `until` ends it with that error; one in a cell is that cell's error.
   */
  evaluate(max: number, every?: number): RowsResult;
};

/** The name bound to the current row inside a generator's expressions (#365). */
export const ROW = 'row';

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
  // An array name (#406) is evaluated when asked for, with the session's limits, against the current values.
  const arrayResult = (name: string): NameResult | undefined => {
    const expr = program.arrays?.get(name);
    if (expr) return evaluateArray(expr, n => results.get(n), new Budget(limits.maxSteps, limits.maxDepth * 5));
    // An array name with an error reads as that error.
    const broken = program.names.get(name)?.kind === 'array' ? program.broken.get(name) : undefined;
    return broken ? { kind: 'error', message: broken.message, ...(broken.span ? { span: broken.span } : {}) } : undefined;
  };
  return {
    program,
    get: name => lookup(name) ?? records.get(name) ?? arrayResult(name),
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
    compileRows(spec) {
      const problems: { part: RowsPart; diagnostic: Diagnostic }[] = [];
      const deps = new Set<string>();
      const take = (part: RowsPart, c: { deps: ReadonlySet<string>; diagnostics: readonly Diagnostic[] }) => {
        for (const d of c.deps) deps.add(d);
        if (c.diagnostics[0]) problems.push({ part, diagnostic: c.diagnostics[0] });
      };
      const from = parseRowExpression(program, spec.from, { id: 'from', limits, record: true, unbound: { name: ROW, message: `"${ROW}" is the current row; from gives the first row, so it can't read ${ROW}` } });
      take('from', from);
      const scope = { name: ROW, type: from.type };
      const next = parseRowExpression(program, spec.next, { id: 'next', limits, record: true, scope });
      take('next', next);
      // next gives the row after row, so it must be the same type as from.
      if (next.expr && from.expr && from.type !== 'unknown' && next.type !== 'unknown') {
        const message = typeof from.type === 'string'
          ? typeof next.type === 'string' ? undefined : `next must give a number, like from; it gives a record { ${fieldList(next.type)} }`
          : typeof next.type === 'string' ? `next must give a record { ${fieldList(from.type)} }, like from; it gives a number`
          : (why => why && `next must give a record with the same fields as from: { ${fieldList(from.type as Shape)} } and { ${fieldList(next.type as Shape)} }; ${why}`)(sameShape(from.type, next.type));
        if (message) problems.push({ part: 'next', diagnostic: { severity: 'error', message, span: next.expr.span } });
      }
      const until = spec.until === undefined ? undefined : parseRowExpression(program, spec.until, { id: 'until', limits, scope });
      if (until) take('until', until);
      const cells = spec.cells.map((text, i) => { const c = parseRowExpression(program, text, { id: 'value', limits, scope }); take(i, c); return c; });
      problems.sort((a, b) => rank(a.part) - rank(b.part));
      const chain = problems.find(p => typeof p.part === 'string');
      return {
        deps,
        problems,
        evaluate(max, every = 1) {
          if (chain || !from.expr || !next.expr || (until && !until.expr)) {
            const d = chain?.diagnostic;
            return { count: 0, shown: [], cells: [], end: { kind: 'error', part: (chain?.part ?? 'from') as 'from' | 'next' | 'until', row: 0, message: d?.message ?? 'invalid expression', ...(d ? { span: d.span } : {}) } };
          }
          return evaluateRows({ name: ROW, from: from.expr, next: next.expr, ...(until?.expr ? { until: until.expr } : {}), cells: cells.map(c => c.expr ?? { kind: 'error', message: c.diagnostics[0]?.message ?? 'invalid expression', ...(c.diagnostics[0] ? { span: c.diagnostics[0].span } : {}) }) },
            n => results.get(n), max, every, new Budget(limits.maxSteps, limits.maxDepth * 5));
        },
      };
    },
  };
}

const rank = (part: RowsPart): number => (part === 'from' ? -3 : part === 'next' ? -2 : part === 'until' ? -1 : part);
