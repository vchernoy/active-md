import { inputMembers, sameInput, writeFields } from './record-input.js';
import { constant } from './builtins.js';
import { suggestion } from './suggest.js';
import { Budget, DocumentArrayStore, canonicalStructuredInput, checkInputValue, evaluate, evaluateArray, evaluateChanges, evaluateDefinition, evaluateDisplay, evaluateExpr, evaluateRows, evaluationProgram, withArrays, type RowsResult } from './evaluate.js';
import { formatDomain } from './input-constraints.js';
import { parseExpression, parseRowExpression } from './parser.js';
import { lengthOf, possibleLength, type LengthRange } from './lengths.js';
import { missingIn, PRESENT } from './missing.js';
import { arrayTypeName, fieldList, isArrayType, sameArray, sameShape } from './records.js';
import { DEFAULT_LIMITS, MAX_ARRAY_INPUT_TOTAL, type Diagnostic, type Expr, type InputArray, type InputRecord, type InputValue, type Limits, type NameResult, type Program, type Result, type DisplayResult, type NoneResult, type ScalarResult, type Shape } from './types.js';

/** A numeric precondition evaluated before an action. Zero returns the supplied plain text. */
export interface ApplyGuard {
  readonly require: string;
  readonly message: string;
}

/** Steps for folding one action's constant fields (#566, #563), shared by all of them; a field that reads a live name is never a constant here. */
const APPLY_FOLD_STEPS = 10_000;

export type Session = {
  readonly program: Program;
  /**
   * Current result of a document name or built-in constant, or undefined if unknown. A
   * record-valued name gives `{ kind: 'record', fields }` (#333); read its fields by their dotted
   * names (`student.age`). An array-valued name, including an array input (#86), gives
   * `{ kind: 'array', items }`; `allInputValues()` snapshots every input together. A missing number (#547)
   * gives `{ kind: 'none' }`, and is `null` inside an array; an input never has one.
   */
  get(name: string): NameResult | undefined;
  /**
   * Current value of every numeric input. Array inputs (#86) are never included, so a host that saves
   * and restores this map keeps working unchanged; use `allInputValues()` to save them too.
   */
  inputValues(): ReadonlyMap<string, number>;
  /**
   * Current value of every input: numeric inputs, then string inputs, then the array inputs (#86) in
   * declaration order, each as a frozen array preserving order and repetitions unless the host binds it.
   * Whole record inputs follow the arrays as deeply frozen snapshots. A new map each call.
   */
  allInputValues(): ReadonlyMap<string, InputValue>;
  /**
   * Set an input. Returns an error message (and changes nothing) if the value is rejected. An array
   * input takes an ordered array of its declared element type, including repeats;
   * a number for an array input, or an array for a numeric one, is rejected. Supply all
   * fields of a record input together. Individual dotted writes are rejected.
   */
  set(name: string, value: InputValue): string | undefined;
  /**
   * Atomically validate and set a map of whole, declared inputs. The final combined array-member
   * limit is checked against the current values, not defaults or an intermediate edit. No pending
   * change is published on rejection. The optional host validator sees canonical values before
   * commit, as in apply. A no-op preserves results; successful changes join an enclosing batch,
   * otherwise recompute and notify once. A listener throwing after commit does not undo the inputs.
   * Reentrant writes during validation and immediate notification are rejected as in apply.
   */
  setMany(changes: ReadonlyMap<string, InputValue>, validate?: (name: string, value: InputValue) => string | undefined): string | undefined;
  /** Check the record shape and writable targets, and each field that is a constant against its input (#563).
   * A field that reads an input is not evaluated here; it is checked on commit. */
  checkApply(expression: string, sourceName?: string, protectedNames?: ReadonlySet<string>, guard?: ApplyGuard): string | undefined;
  /** Evaluate against committed values. An optional edit supplies event.value and is committed
   * unless overridden by the returned record. Both the edit and its replacement are validated.
   * A rejected action leaves every input unchanged. Ordinary downstream formula errors remain results. */
  apply(expression: string | undefined, edit?: { name: string; value: InputValue }, validate?: (name: string, value: InputValue) => string | undefined, guard?: ApplyGuard): string | undefined;
  /** Put every input back to its default, array inputs included. */
  reset(): void;
  /**
   * Several `set` calls as one change: each is checked and stored at once, and results are evaluated, and listeners
   * called, once, after `run`. Until then `get` gives the results from before; `inputValues` has the new values.
   */
  batch<T>(run: () => T): T;
  /**
   * The smallest and largest number of elements an array name can have over every input in its declared
   * range (CALC-NESTED "Lengths"): a document array, a record's array field (`b.rates`) or an array input
   * (0 to MAX_ARRAY_INPUT_LENGTH members). `element` is the same for the elements of an array of arrays.
   * Undefined for other names, names with an error, and arrays the analysis can't bound. Computed when asked.
   */
  lengthOf(name: string): LengthRange | undefined;
  /** Called with changed names after set, setMany, apply or reset. Returns an unsubscribe function. */
  subscribe(listener: (changed: ReadonlySet<string>) => void): () => void;
  /**
   * Compile a binding expression. Scoped constants shadow program names in this expression only. An
   * expression that can be missing (#547) is an error diagnostic; with `{ missing: true }` it compiles, and
   * `evaluate` can then give `{ kind: 'none' }`. Pass it only where a missing number has a display of its own.
   */
  compile(text: string, id: string | undefined, constants: ReadonlyMap<string, number> | undefined, options: AllowMissing): CompiledMissingExpression;
  compile(text: string, id?: string, constants?: ReadonlyMap<string, number>): CompiledExpression;
  /** Compile a scalar for plain-text display. Numeric-only sinks use compile. `{ missing: true }` is as for compile. */
  compileDisplay(text: string, id: string | undefined, constants: ReadonlyMap<string, number> | undefined, options: AllowMissing): CompiledMissingExpression<DisplayResult>;
  compileDisplay(text: string, id?: string, constants?: ReadonlyMap<string, number>): CompiledDisplayExpression;
  /**
   * Compile a row generator (#365): `from` gives the first row (a number or a record), `next` the
   * row after `row`, `until` the stop condition over `row`, and `cells` the scalars read from each
   * shown row. Inside `next`, `until` and `cells`, `row` is the current row; it shadows a document
   * name `row`, and block locals shadow it. `from` can't read it. With `rows` (#517) instead of
   * `next`, the rows are the elements of that array, after `from` when it is given; `rows` can't
   * read `row` either. A cell that can be missing (#547) is that cell's problem, unless `missing` allows it:
   * `true` for every cell, or the number of first cells that may be missing.
   */
  compileRows(spec: RowsSpec & { displayColumns?: undefined; missing: true | number }): CompiledRows<Result | NoneResult>;
  compileRows(spec: RowsSpec & { displayColumns?: number; missing: true | number }): CompiledRows<ScalarResult>;
  compileRows(spec: RowsSpec & { displayColumns: number }): CompiledRows<DisplayResult>;
  compileRows(spec: RowsSpec): CompiledRows;
};

/** The expressions of a row generator (#365), as written in a document. */
export type RowsSpec = { until?: string; cells: readonly string[] }
  & ({ from: string; next: string; rows?: undefined } | { from?: string; rows: string; next?: undefined });
/** Which expression of a generator a problem is in: `from`, `next`, `rows`, `until`, or a cell by its index. */
export type RowsPart = 'from' | 'next' | 'rows' | 'until' | number;

export type CompiledRows<T extends ScalarResult = Result> = {
  /** Indices of string cells among the first displayColumns cells. Other cells must be numeric. */
  readonly stringColumns?: ReadonlySet<number>;
  /** Every document name the generator can read. */
  readonly deps: ReadonlySet<string>;
  /** Compile problems, at most one per expression, in the order from, next or rows, until, cells. */
  readonly problems: readonly { part: RowsPart; diagnostic: Diagnostic }[];
  /**
   * Generate up to `max` rows against the session's current results and evaluate the cells of the
   * rows `every` shows (every Nth, and always the last). One step budget covers the whole chain.
   * A problem in `from`, `next` or `until` ends it with that error; one in a cell is that cell's error.
   */
  evaluate(max: number, every?: number): RowsResult<T>;
  /**
   * The smallest and largest number of elements `rows` can have over every input in its declared range
   * (CALC-NESTED "Lengths", the part `rows=` needs), or undefined when there is no `rows`, it has a
   * problem, or the analysis can't bound it. Computed when asked.
   */
  rowsLength(): LengthRange | undefined;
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

/** The option of a host that shows a missing number (#547). */
export type AllowMissing = { readonly missing: true };
/** An expression compiled with `{ missing: true }` (#547). `missing`: it can be missing, whatever its value is now. */
export type CompiledMissingExpression<T extends DisplayResult = Result> = Omit<CompiledExpression, 'evaluate'> & {
  readonly string?: true;
  readonly missing?: true;
  evaluate(): T | NoneResult;
};

export type CompiledDisplayExpression = Omit<CompiledExpression, 'evaluate'> & {
  readonly string?: true;
  evaluate(): DisplayResult;
};

function same(a: ScalarResult | undefined, b: ScalarResult | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.kind === 'none' || b.kind === 'none') return a.kind === b.kind;
  if (a.kind === 'error') return b.kind === 'error' && a.message === b.message;
  return a.kind === b.kind && Object.is(a.value, b.value);
}

/**
 * Whether two results of `session.get` for an array name are the same (#413): equal items, compared
 * deeply (numbers, strings, records in written order, nested arrays), or errors with the same message
 * and position. Iterative, so a deeply nested value can't overflow the stack; the items are already
 * bounded by the array and host-result limits.
 */
function sameArrayResult(a: NameResult, b: NameResult): boolean {
  if (a.kind === 'error' || b.kind === 'error') {
    if (a.kind !== 'error' || b.kind !== 'error' || a.message !== b.message) return false;
    const [x, y] = [a.span, b.span];
    return x === y || (!!x && !!y && x.block === y.block && x.start === y.start && x.end === y.end);
  }
  if (a.kind !== 'array' || b.kind !== 'array') return a === b;
  const stack: [unknown, unknown][] = [[a.items, b.items]];
  while (stack.length) {
    const [x, y] = stack.pop()!;
    if (Object.is(x, y)) continue;
    if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null) return false;
    if (Array.isArray(x) !== Array.isArray(y)) return false;
    if (Array.isArray(x)) {
      const ys = y as readonly unknown[];
      if (x.length !== ys.length) return false;
      for (let i = 0; i < x.length; i++) stack.push([x[i], ys[i]]);
      continue;
    }
    const kx = Object.keys(x), ky = Object.keys(y);
    if (kx.length !== ky.length) return false;
    for (let i = 0; i < kx.length; i++) {
      if (kx[i] !== ky[i]) return false;
      stack.push([(x as Record<string, unknown>)[kx[i]!], (y as Record<string, unknown>)[kx[i]!]]);
    }
  }
  return true;
}

/** The most evaluations of `maxSteps` that one `batch` may take, however many inputs it sets. */
const MAX_BATCH_PASSES = 10;

/** A live evaluation of a program: inputs can change, and only affected names are recomputed. */
export function createSession(program: Program, limits: Limits = DEFAULT_LIMITS): Session {
  const prepared = program;
  program = evaluationProgram(program, limits);
  const textInputs = new Map(program.textInputs?.map(i => [i.name, i]));
  const values = new Map<string, number | string>([...program.inputs, ...textInputs.values()].map(i => [i.name, i.default]));
  // Array inputs (#86) hold canonical frozen arrays; they are read through `read`, never through `results`.
  const arrayInputs = new Map((program.arrayInputs ?? []).map(i => [i.name, i] as const));
  const arrays = new Map<string, InputArray>((program.arrayInputs ?? []).map(i => [i.name, i.default]));
  const recordInputs = new Map((program.recordInputs ?? []).map(i => [i.name, i] as const));
  const recordValues = new Map<string, InputRecord>();
  const fields = new Map<string, number | string>();
  const storeRecord = (name: string, value: InputRecord, dirty?: Set<string>) => {
    recordValues.set(name, value);
    writeFields(name, value, fields, arrays, dirty);
  };
  for (const i of recordInputs.values()) storeRecord(i.name, i.default);
  // Array-valued record leaves live alongside document arrays for reads only.
  const snapshot = () => new Map<string, InputValue>([...values,
    ...[...arrayInputs.keys()].map(name => [name, arrays.get(name)!] as const), ...recordValues]);
  const defaults = [...arrayInputs.values(), ...recordInputs.values()].reduce((total, i) => total + inputMembers(i.default), 0);
  let arrayMembers = defaults;
  const results = evaluate(program, new Map(), limits);
  const read = withArrays(results, arrays);
  const listeners = new Set<(changed: ReadonlySet<string>) => void>();

  // Definitions are in a valid order: each reads only earlier ones. A pass recomputes a definition
  // when its input changed or a definition it reads changed, in document order. It visits only
  // those (#371): the later definitions that read each definition are listed once, so a change
  // costs what it reaches, not the length of the program.
  const defs = program.definitions;
  const indexOf = new Map<string, number>();
  defs.forEach((d, i) => indexOf.set(d.name, i));
  const readers: number[][] = defs.map(() => []);
  // The definitions that read each array input (#86), which is not a definition itself.
  const arrayReaders = new Map<string, number[]>([...arrays.keys()].map(name => [name, []]));
  defs.forEach((d, i) => {
    for (const dep of d.deps) {
      const j = indexOf.get(dep);
      if (j !== undefined && j < i) readers[j]!.push(i);
      arrayReaders.get(dep)?.push(i);
    }
  });
  // Computed arrays (#413) have no definition, so the definition pass above can't see them change.
  // After each pass, an array is affected when a name it reads was set or changed. `arrayDeps` names
  // record fields one by one, a whole record as all of its fields, so `r.j` changing doesn't touch an
  // array that reads only `r.k`. An affected array a host has read is evaluated again and reported only
  // if its result differs; one nobody has read is reported without being evaluated, since there is
  // nothing to compare it with. The evaluations of one pass share one step budget (DESIGN §4.10):
  // once it runs out, the remaining affected arrays are dropped from the cache and reported like
  // unread ones, and the next get evaluates them afresh.
  const arrayCache = new Map<string, NameResult>();
  const computedArrays = [...program.arrays?.keys() ?? []].filter(name => !arrays.has(name));
  // The computed arrays that read each name, by position, listed once: like the definitions above,
  // a change costs the arrays it reaches, not every array in the document.
  const computedReaders = new Map<string, number[]>();
  // Without known deps (a program built elsewhere), any change may affect the array.
  const readAnything: number[] = [];
  computedArrays.forEach((name, i) => {
    const deps = program.arrayDeps?.get(name);
    if (!deps) readAnything.push(i);
    else for (const dep of deps) {
      const list = computedReaders.get(dep);
      if (list) list.push(i); else computedReaders.set(dep, [i]);
    }
  });
  const refreshArrays = (dirty: ReadonlySet<string>, changed: Set<string>): void => {
    if (!computedArrays.length) return;
    const affected = new Set(readAnything);
    const reach = (name: string): void => {
      for (const i of computedReaders.get(name) ?? []) affected.add(i);
    };
    for (const names of [dirty, changed]) for (const name of names) {
      reach(name);
      // A dep that names a whole record covers each of its fields, at any depth.
      for (let i = name.indexOf('.'); i > 0; i = name.indexOf('.', i + 1)) reach(name.slice(0, i));
    }
    // In document order, so what is reported, and what the shared budget covers, is deterministic.
    let budget: Budget | undefined;
    for (const i of [...affected].sort((a, b) => a - b)) {
      const name = computedArrays[i]!;
      const before = arrayCache.get(name);
      if (!before) { changed.add(name); continue; }
      budget ??= new Budget(limits.maxSteps, limits.maxDepth * 5, true);
      const after = budget.remaining() > 0 ? evaluateArrayName(name, program.arrays!.get(name)!, budget) : undefined;
      // Out of steps: the result may be the shared budget's error rather than the array's own.
      if (!after || (after.kind === 'error' && budget.remaining() <= 0)) { arrayCache.delete(name); changed.add(name); continue; }
      // An unchanged result keeps the object hosts already hold.
      if (!sameArrayResult(before, after)) { arrayCache.set(name, after); changed.add(name); }
    }
  };
  // Marks a definition queued in the current pass, so each is queued once without clearing an array per pass.
  const queued = new Uint32Array(defs.length);
  let pass = 0;
  /** The names set so far in a `batch`, and how many calls set them. */
  let held: Set<string> | undefined;
  let sets = 0;
  /** Evaluate what a batch has set so far, for a reader inside it. */
  const settle = (): void => {
    if (!held?.size) return;
    const names = held, passes = Math.min(2 * sets, MAX_BATCH_PASSES);
    held = undefined;
    sets = 0;
    try { recompute(names, passes); } finally { held = new Set(); }
  };
  /** Cross-cell cache of plain computed document arrays for the current settled input state (#481). */
  const sessionArrayStore = new DocumentArrayStore();
  const readBudget = (): Budget => new Budget(limits.maxSteps, limits.maxDepth * 5, false, false, held ? undefined : sessionArrayStore);
  // `passes`: a batch has at least the steps its `set` calls would have had one by one, up to a limit. Twice the
  // calls, because a budget ends at the definition that doesn't fit in it.
  const recompute = (dirty: ReadonlySet<string>, passes = 1): void => {
    sessionArrayStore.clear();
    if (held) { for (const name of dirty) held.add(name); sets++; return; }
    const changed = new Set<string>();
    let budget = new Budget(limits.maxSteps, limits.maxDepth * 5, true);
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
    for (const name of dirty) {
      const i = indexOf.get(name);
      if (i !== undefined) queue(i);
      // A changed array input is itself a change, so its controls and views hear about it.
      const readersOf = arrayReaders.get(name);
      if (readersOf) {
        changed.add(name);
        if (name.includes('.')) changed.add(name.slice(0, name.indexOf('.')));
        for (const j of readersOf) queue(j);
      }
    }
    while (heap.length) {
      const i = next();
      const def = defs[i]!;
      const evaluated = () => evaluateDefinition(program, def.name, results, values, budget, arrays, fields);
      const fresh = budget.own() === limits.maxSteps;
      let r = evaluated();
      if (r.kind === 'error' && budget.own() < 0 && passes > 1) {
        // Out of steps: the next pass starts here, or after this definition if it had all the steps of this one.
        passes--;
        budget = new Budget(limits.maxSteps, limits.maxDepth * 5, true);
        if (!fresh) r = evaluated();
      }
      if (!same(r, results.get(def.name))) {
        changed.add(def.name);
        if (def.kind === 'input' && def.record) changed.add(def.record);
        for (const j of readers[i]!) queue(j);
      }
      results.set(def.name, r);
    }
    refreshArrays(dirty, changed);
    if (changed.size) for (const l of [...listeners]) l(changed);
  };

  const lookup = (name: string): ScalarResult | undefined => {
    const value = !program.names.has(name) ? constant(name) : undefined;
    return results.get(name) ?? (value === undefined ? undefined : { kind: 'value', value });
  };
  // A record's fields come from its source, so its entry never changes (and is never in a change set).
  const records = new Map<string, NameResult>();
  // Shared by every get: frozen, so a host can't change what later calls return.
  for (const [name, shape] of program.records ?? []) records.set(name, Object.freeze({ kind: 'record', fields: Object.freeze([...shape.keys()]) }));
  // An array name (#406) is evaluated when asked for, with the session's limits, against the current values.
  // Array results are frozen by evaluateArray; an error result is frozen here, so the one result a
  // session keeps (#413) can't be changed by a host.
  const evaluateArrayName = (name: string, expr: Expr, budget = new Budget(limits.maxSteps, limits.maxDepth * 5)): NameResult => {
    const r = evaluateArray(expr, read, budget, name, program.rowShapes?.has(name) ? 'record' : program.nestedArrays?.has(name) ? 'array' : program.stringArrays?.has(name) ? 'string' : false);
    return r.kind === 'error' ? Object.freeze({ ...r, ...(r.span ? { span: Object.freeze({ ...r.span }) } : {}) }) : r;
  };
  const arrayResult = (name: string): NameResult | undefined => {
    const expr = program.arrays?.get(name);
    if (expr) {
      // A computed array's result is kept once read, and refreshed by recompute when a name it
      // reads changes (#413), so a host that re-reads after a notification gets the same value
      // without a second evaluation. Array inputs are read fresh: they are reported directly.
      if (arrays.has(name)) return evaluateArrayName(name, expr);
      const cached = arrayCache.get(name);
      if (cached) return cached;
      const budget = readBudget();
      const result = evaluateArrayName(name, expr, budget);
      // An error of the page's limit (#661) is not the array's own: the next page's work evaluates it again.
      if (!budget.pageSpent()) arrayCache.set(name, result);
      return result;
    }
    // An array name with an error reads as that error.
    const broken = program.names.get(name)?.kind === 'array' ? program.broken.get(name) : undefined;
    return broken ? { kind: 'error', message: broken.message, ...(broken.span ? { span: broken.span } : {}) } : undefined;
  };
  // Definitions that read no input, directly or through others: their results never change. Listed once, for the first action.
  let fixed: ReadonlySet<string> | undefined;
  const fixedNames = (): ReadonlySet<string> => {
    if (fixed) return fixed;
    const names = new Set<string>();
    for (const d of defs) if (d.kind !== 'input' && [...d.deps].every(dep => names.has(dep))) names.add(d.name);
    return fixed = names;
  };
  let inputs: ReadonlySet<string> | undefined;
  const inputNames = () => inputs ??= new Set([...values.keys(), ...arrayInputs.keys(), ...recordInputs.keys()]);
  const check = (text: string, source?: string, protectedNames?: ReadonlySet<string>, guard?: ApplyGuard) => {
    if (text.length > limits.maxSourceLength) return 'apply expression is too long';
    // Like a generated row, event lives only in this expression's frame. A called function
    // can receive event.value as an argument but cannot capture the caller's local names.
    const type: Shape = new Map([['value', source === undefined ? 'number' : textInputs.has(source) ? 'string' : recordInputs.get(source)?.shape ?? arrayInputs.get(source)?.type ?? (arrayInputs.has(source) ? 'array' : 'number')]]);
    const conflict = program.names.has('event') ? 'apply: "event" conflicts with a document name'
      : source === undefined ? 'event.value is available only for an input edit' : undefined;
    const scope = { name: 'event', type, ...(conflict ? { conflict } : {}) };
    let condition: Expr | undefined;
    if (guard) {
      if (guard.require.length > limits.maxSourceLength) return 'require expression is too long';
      if (!guard.require.trim() || !guard.message.trim()) return 'require and message must both be nonempty';
      const test = parseRowExpression(program, guard.require, { id: 'require', limits, scope });
      if (!test.expr) return 'require: ' + (test.diagnostics[0]?.message ?? 'expected a number');
      const unsure = missingIn(program, guard.require)?.expression(test.expr, { need: 'a condition needs a number', scope: { name: 'event', value: PRESENT } }).diagnostics[0];
      if (unsure) return 'require: ' + unsure.message;
      condition = test.expr;
    }
    const parsed = parseRowExpression(program, text, { id: 'apply', limits, record: true, scope });
    if (!parsed.expr || typeof parsed.type === 'string' || !parsed.type.size)
      return parsed.diagnostics[0]?.message ?? 'apply needs a nonempty record of input values';
    const target = (name: string) => protectedNames?.has(name) ? `"${name}" is a protected input`
      // A target whose declaration failed already has its own error (#603), as a read of it does.
      : !values.has(name) && !arrayInputs.has(name) && !recordInputs.has(name) ? (program.broken.has(name) ? `depends on an error in ${name}` : `"${name}" is not an input${program.names.has(name) ? '' : suggestion(name, inputNames())}`) : undefined;
    if (source !== undefined) {
      const problem = target(source);
      if (problem) return problem;
    }
    for (const [name, type] of parsed.type) {
      const problem = target(name);
      if (problem) return problem;
      const record = recordInputs.get(name);
      if (record) {
        if (!(type instanceof Map)) return `"${name}" takes a record`;
        const why = sameShape(record.shape, type);
        if (why) return `"${name}" takes a matching record: ${why}`;
      } else if (arrayInputs.has(name)) {
        const expected = arrayInputs.get(name)!.type ?? 'array';
        if (!isArrayType(type) || sameArray(expected, type)) return `"${name}" takes ${arrayTypeName(expected)}`;
      } else if (textInputs.has(name)) {
        if (type !== 'string') return `"${name}" takes a string`;
      } else if (type !== 'number') return `"${name}" takes a number`;
    }
    // An input always has a value (#547): a field that can be missing is refused here, whatever it is now.
    const written = parsed.expr.kind === 'record' ? new Map(parsed.expr.fields.map(f => [f.name, f.expr] as const)) : undefined;
    const analysis = missingIn(program, text);
    if (analysis) {
      const { value, diagnostics } = analysis.expression(parsed.expr, { scope: { name: 'event', value: PRESENT } });
      if (diagnostics[0]) return diagnostics[0].message;
      for (const name of parsed.type.keys()) {
        const problem = analysis.field(value, name, written?.get(name), `the input "${name}" needs a value`);
        if (problem) return problem;
      }
    }
    // A field that is a constant its input refuses can never apply: outside a finite domain (#566), a range,
    // a length or a string domain (#563). Each field is evaluated alone and reads only constant definitions, so
    // one that reads a live name fails at once and waits for the commit. A field with an error of its own waits too.
    const fold = new Budget(APPLY_FOLD_STEPS);
    const constants = (name: string) => fixedNames().has(name) ? results.get(name) : undefined;
    for (const name of parsed.type.keys()) {
      if (fold.remaining() <= 0) break;
      const { span } = parsed.expr;
      const expr: Expr = written?.get(name) ?? { kind: 'field', of: parsed.expr, name, nameSpan: span, span };
      const patch = evaluateChanges({ kind: 'record', fields: [{ name, nameSpan: span, expr }], span }, constants, fold);
      if (typeof patch === 'string') continue;
      const value = patch.get(name)!;
      const domain = program.inputs.find(d => d.name === name)?.domain ?? arrayInputs.get(name)?.domain;
      const outside = domain && (Array.isArray(value) ? value : [value]).find(v => !domain.includes(v as number));
      if (domain && outside !== undefined) return `"${name}" takes one of ${formatDomain(domain)}, not ${outside}`;
      const issue = checkInputValue(program, name, value);
      if (issue) return naming(name, issue);
    }
    return { expr: parsed.expr, guard: condition && guard ? { condition, message: guard.message } : undefined };
  };

  const capacityProblem = `array inputs can hold at most ${MAX_ARRAY_INPUT_TOTAL} values in one document`;
  // Stage canonical copies against the current inputs. No values, results, batch bookkeeping or
  // listeners are touched until commit; an action may replace its tentative source edit.
  const transaction = (validate?: (name: string, value: InputValue) => string | undefined, keepEqualRecords = false) => {
    const pending = new Map<string, InputValue>();
    let count = arrayMembers;
    let stagedMembers = 0;
    const stage = (name: string, value: InputValue): string | undefined => {
      const input = arrayInputs.get(name) ?? recordInputs.get(name);
      if (input) {
        const next = canonicalStructuredInput(input, value);
        if (typeof next === 'string') return next;
        value = next;
        const previous = pending.get(name);
        const prior = previous ?? arrays.get(name) ?? recordValues.get(name)!;
        const members = inputMembers(next);
        const priorMembers = inputMembers(prior);
        count += members - priorMembers;
        stagedMembers += members - (previous === undefined ? 0 : priorMembers);
      } else {
        const problem = checkInputValue(program, name, value);
        if (problem) return problem;
      }
      pending.set(name, value);
      return validate?.(name, value);
    };
    const commit = (validateAll?: (name: string, value: InputValue) => string | undefined): string | undefined => {
      if (count > MAX_ARRAY_INPUT_TOTAL) return capacityProblem;
      // setMany validates the complete frozen patch before any host callback. apply
      // keeps its existing per-edit validation, including the tentative source edit.
      if (validateAll) for (const [name, value] of pending) {
        const problem = validateAll(name, value);
        if (problem !== undefined) return naming(name, problem);
      }
      const dirty = new Set<string>();
      for (const [name, value] of pending) {
        if (typeof value !== 'object') {
          if (Object.is(values.get(name), value)) continue;
          values.set(name, value);
        } else if (Array.isArray(value)) {
          if (sameInput(arrays.get(name)!, value)) continue;
          arrays.set(name, value);
        } else {
          // setMany has the same record no-op semantics as set; retain apply's existing write.
          if (keepEqualRecords && sameInput(recordValues.get(name)!, value)) continue;
          storeRecord(name, value as InputRecord, dirty);
          continue;
        }
        dirty.add(name);
      }
      arrayMembers = count;
      if (dirty.size) recompute(dirty);
      return undefined;
    };
    return { pending, stage, commit, stagedMembers: () => stagedMembers };
  };

  let applying = false;
  return {
    program,
    get: name => lookup(name) ?? records.get(name) ?? arrayResult(name),
    inputValues: () => new Map(program.inputs.map(i => [i.name, values.get(i.name) as number])),
    allInputValues: snapshot,
    checkApply(text, source, protectedNames, guard) {
      const result = check(text, source, protectedNames, guard);
      return typeof result === 'string' ? result : undefined;
    },
    apply(text, edit, validate, guard) {
      if (guard && text === undefined) return 'require needs an apply expression';
      if (applying) return 'an action is already in progress';
      settle();
      applying = true;
      try {
        const transactionResult = transaction(validate);
        const { pending, stage } = transactionResult;
        const source = edit?.name;
        if (edit && source !== undefined) {
          const problem = stage(source, edit.value);
          if (problem !== undefined) return problem;
        }
        if (text !== undefined) {
          const action = check(text, source, undefined, guard);
          if (typeof action === 'string') return action;
          const budget = new Budget(limits.maxSteps, limits.maxDepth * 5);
          const changes = evaluateChanges(action.expr, read, budget, source === undefined ? undefined : pending.get(source), action.guard);
          if (typeof changes === 'string') return changes;
          for (const [name, value] of changes) {
            const problem = stage(name, value);
            if (problem !== undefined) return naming(name, problem);
          }
        }
        return transactionResult.commit();
      } finally { applying = false; }
    },
    setMany(changes, validate) {
      if (applying) return 'an action is already in progress';
      applying = true;
      try {
        // Copy only distinct, declared input names before inspecting any values. A malformed
        // host iterator cannot create an unbounded list or reenter the session with a write.
        const requested = new Map<string, InputValue>();
        try {
          for (const [name, value] of changes) {
            if (typeof name !== 'string') return 'input names must be strings';
            if (!inputNames().has(name)) return `"${name}" is not an input`;
            if (requested.has(name)) return `"${name}" is supplied more than once`;
            requested.set(name, value);
          }
        } catch {
          return 'invalid input map';
        }
        const tx = transaction(undefined, true);
        // Session input order (numeric, text, arrays, records), not the map's
        // insertion order, controls validation and dirty names.
        for (const name of inputNames()) {
          if (!requested.has(name)) continue;
          const problem = tx.stage(name, requested.get(name)!);
          if (problem !== undefined) return naming(name, problem);
          // With distinct targets, the staged members alone are a lower bound on the
          // final total. Reject an impossibly large patch without holding unbounded copies;
          // this cannot reject a grow/shrink transaction that fits at the final snapshot.
          if (tx.stagedMembers() > MAX_ARRAY_INPUT_TOTAL) return capacityProblem;
        }
        // Do not settle an enclosing batch. Its current inputs are authoritative for validation,
        // and its earlier dirty names must stay pending even if this transaction is rejected.
        return tx.commit(validate);
      } finally { applying = false; }
    },
    set(name, value) {
      if (applying) return 'an action is already in progress';
      const input = arrayInputs.get(name) ?? recordInputs.get(name);
      if (input) {
        const next = canonicalStructuredInput(input, value);
        if (typeof next === 'string') return next;
        const current = arrays.get(name) ?? recordValues.get(name)!;
        if (sameInput(current, next)) return undefined;
        const count = arrayMembers - inputMembers(current) + inputMembers(next);
        if (count > MAX_ARRAY_INPUT_TOTAL) return `array inputs can hold at most ${MAX_ARRAY_INPUT_TOTAL} values in one document`;
        const dirty = new Set<string>();
        if (Array.isArray(next)) {
          arrays.set(name, next);
          dirty.add(name);
        } else storeRecord(name, next as InputRecord, dirty);
        arrayMembers = count;
        if (dirty.size) recompute(dirty);
        return undefined;
      }
      const problem = checkInputValue(program, name, value);
      if (problem) return problem;
      if (Object.is(values.get(name), value)) return undefined;
      values.set(name, value as number | string);
      recompute(new Set([name]));
      return undefined;
    },
    reset() {
      if (applying) return;
      const dirty = new Set<string>();
      for (const i of [...program.inputs, ...textInputs.values()]) if (!Object.is(values.get(i.name), i.default)) { values.set(i.name, i.default); dirty.add(i.name); }
      arrayMembers = defaults;
      for (const i of recordInputs.values()) storeRecord(i.name, i.default, dirty);
      for (const i of program.arrayInputs ?? []) {
        const current = arrays.get(i.name)!;
        if (sameInput(current, i.default)) continue;
        arrays.set(i.name, i.default);
        dirty.add(i.name);
      }
      if (dirty.size) recompute(dirty);
    },
    batch(run) {
      if (held) return run();
      held = new Set();
      sets = 0;
      try { return run(); } finally {
        // A listener that throws must not leave the session holding later changes.
        try { settle(); } finally { held = undefined; }
      }
    },
    lengthOf: name => lengthOf(prepared, name),
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    compile: ((text: string, id?: string, constants?: ReadonlyMap<string, number>, options?: AllowMissing) => compile(text, id, constants, false, options?.missing === true)) as Session['compile'],
    compileDisplay: ((text: string, id?: string, constants?: ReadonlyMap<string, number>, options?: AllowMissing) => compile(text, id, constants, true, options?.missing === true)) as Session['compileDisplay'],
    compileRows: compileRows as Session['compileRows'],
  };

  function compile(text: string, id: string | undefined, constants: ReadonlyMap<string, number> | undefined, display: boolean, missing: boolean): CompiledMissingExpression<DisplayResult> {
    const c = parseExpression(program, text, id, limits, constants, display, missing);
    // The analysis refuses an expression that can be missing unless the host allows it; so does its value.
    const present = (r: ScalarResult): ScalarResult => (r.kind === 'none' && !missing ? { kind: 'error', message: 'this number is missing', ...(original ? { span: original.span } : {}) } : r);
    const original = c.expr?.source ?? c.expr;
    // When the budget can't cover the program's cost bound, the session runs the unsimplified graph
    // (#275), where no name is folded, so even a reference to `Single = 1` would never be proven a
    // constant. Fold against the prepared graph instead: the guards below check that every name the
    // expression reads has a successful result in this session, so a name the budget broke still fails.
    const folded = c.expr && c.expr.kind !== 'num' && program !== prepared ? parseExpression(prepared, text, id, limits, constants, display, missing).expr : c.expr;
    return {
      ...(c.string ? { string: true } : {}),
      ...(c.missing ? { missing: true } : {}),
      deps: c.deps,
      sourceDeps: c.sourceDeps,
      // A constant only if the source fits the host's step and nesting limits (#275) and reads no failed name.
      ...(folded?.kind === 'num' && (folded.sourceCost ?? 1) <= limits.maxSteps && (folded.sourceDepth ?? 0) <= limits.maxDepth * 5
        && !folded.guards?.some(name => lookup(name)?.kind === 'error') ? { constant: folded.value } : {}),
      diagnostics: c.diagnostics,
      evaluate() {
        if (!c.expr) return { kind: 'error', message: c.diagnostics[0]?.message ?? 'invalid expression', ...(c.diagnostics[0] ? { span: c.diagnostics[0].span } : {}) };
        // A bare name shows that name's own result, including its error message. A function's name here is a call to one with an error (#675).
        if (original?.kind === 'ref' && program.names.get(original.name)?.kind !== 'function') {
          const result = lookup(original.name);
          if (!display && result?.kind === 'string') return { kind: 'error', message: 'this is a string, not a number', span: original.span };
          return result ? present(result) : { kind: 'error', message: `unknown name "${original.name}"` };
        }
        return present((display ? evaluateDisplay : evaluateExpr)(c.expr, read, readBudget()));
      },
    };
  }

  function compileRows(spec: RowsSpec & { displayColumns?: number; missing?: true | number }): CompiledRows<ScalarResult> {
    const mayMiss = spec.missing === true ? spec.cells.length : spec.missing ?? 0;
    const problems: { part: RowsPart; diagnostic: Diagnostic }[] = [];
    const deps = new Set<string>();
    const take = (part: RowsPart, c: { deps: ReadonlySet<string>; diagnostics: readonly Diagnostic[] }) => {
      for (const d of c.deps) deps.add(d);
      if (c.diagnostics[0]) problems.push({ part, diagnostic: c.diagnostics[0] });
    };
    const unbound = (what: string) => ({ name: ROW, message: `"${ROW}" is the current row; ${what}, so it can't read ${ROW}` });
    const from = spec.from === undefined ? undefined : parseRowExpression(program, spec.from, { id: 'from', limits, record: true, unbound: unbound('from gives the first row') });
    if (from) take('from', from);
    const list = spec.rows === undefined ? undefined : parseRowExpression(program, spec.rows, { id: 'rows', limits, array: true, unbound: unbound('rows gives the rows') });
    if (list) take('rows', list);
    // The current row's type: from's, or (rows= without from) the element type of rows.
    const rowType = from && from.type !== 'unknown' ? from.type : list ? list.type : 'unknown';
    const scope = { name: ROW, type: rowType };
    const next = spec.next === undefined ? undefined : parseRowExpression(program, spec.next, { id: 'next', limits, record: true, scope });
    if (next) take('next', next);
    // next gives the row after row, and every element of rows is a row after from, so each must be the same type as from.
    const after = next ?? list;
    if (after?.expr && from?.expr && from.type !== 'unknown' && after.type !== 'unknown') {
      const [part, what, gives] = next ? ['next' as const, 'next must give', 'it gives'] : ['rows' as const, 'every element of rows must be', 'its elements are'];
      const message = typeof from.type === 'string'
        ? typeof after.type === 'string' ? undefined : `${what} a number, like from; ${gives} records { ${fieldList(after.type)} }`.replace('it gives records', 'it gives a record')
        : typeof after.type === 'string' ? `${what} a record { ${fieldList(from.type)} }, like from; ${gives} ${next ? 'a number' : 'numbers'}`
        : (why => why && `${what} a record with the same fields as from: { ${fieldList(from.type as Shape)} } and { ${fieldList(after.type as Shape)} }; ${why}`)(sameShape(from.type, after.type));
      if (message) problems.push({ part, diagnostic: { severity: 'error', message, span: after.expr.span } });
    }
    const until = spec.until === undefined ? undefined : parseRowExpression(program, spec.until, { id: 'until', limits, scope });
    if (until) take('until', until);
    const displayColumns = spec.displayColumns ?? 0;
    const stringColumns = new Set<number>();
    const cells = spec.cells.map((text, i) => {
      const c = parseRowExpression(program, text, { id: 'value', limits, scope, display: i < displayColumns });
      if (c.string) stringColumns.add(i);
      take(i, c);
      return c;
    });
    // Where a row can hold a missing number (#547). Rows can; the stop condition and, unless the host shows
    // missing numbers, each cell can't.
    const analysis = missingIn(program, spec.from, spec.next, spec.rows, spec.until, ...spec.cells);
    // A bad cell is local to that cell; it must not suppress checks of the chain or other cells.
    if (analysis && !problems.some(p => typeof p.part === 'string')) {
      const note = (part: RowsPart, found: readonly Diagnostic[]) => { if (found[0]) problems.push({ part, diagnostic: found[0] }); };
      let row = PRESENT;
      if (from?.expr) { const r = analysis.expression(from.expr); row = r.value; note('from', r.diagnostics); }
      if (list?.expr) { const r = analysis.rows(row, list.expr); row = r.value; note('rows', r.diagnostics); }
      if (next?.expr) { const r = analysis.steady(row, next.expr, ROW); row = r.value; note('next', r.diagnostics); }
      const scoped = { name: ROW, value: row };
      if (until?.expr) note('until', analysis.expression(until.expr, { scope: scoped, need: 'a condition needs a number' }).diagnostics);
      cells.forEach((c, i) => {
        const found = c.expr && analysis.expression(c.expr, { scope: scoped, ...(i < mayMiss ? {} : { need: 'a value is needed here' }) }).diagnostics;
        if (!found?.length) return;
        note(i, found);
        cells[i] = { ...c, diagnostics: found };
        delete cells[i]!.expr;
      });
    }
    problems.sort((a, b) => rank(a.part) - rank(b.part));
    const chain = problems.find(p => typeof p.part === 'string');
    return {
      deps,
      ...(stringColumns.size ? { stringColumns } : {}),
      problems,
      rowsLength() {
        if (!list?.expr || spec.rows === undefined) return undefined;
        // Analyse the prepared graph, where constants are folded, even when the session runs the source graph (#275).
        const expr = program === prepared ? list.expr : parseRowExpression(prepared, spec.rows, { id: 'rows', limits, array: true }).expr;
        return expr && possibleLength(prepared, expr);
      },
      evaluate(max, every = 1) {
        const step = next?.expr ? { next: next.expr } : list?.expr ? { rows: list.expr } : undefined;
        if (chain || (from && !from.expr) || !step || (!from && !list) || (until && !until.expr)) {
          const d = chain?.diagnostic;
          return { count: 0, shown: [], cells: [], end: { kind: 'error', part: (chain?.part ?? (next || !list ? (from ? 'next' : 'from') : 'rows')) as 'from' | 'next' | 'rows' | 'until', row: 0, message: d?.message ?? (!from && !list ? 'a generator needs from and next, or rows' : 'invalid expression'), ...(d ? { span: d.span } : {}) } };
        }
        return evaluateRows({ name: ROW, displayColumns, ...(mayMiss ? { missing: mayMiss } : {}), ...(from?.expr ? { from: from.expr } : {}), ...step, ...(until?.expr ? { until: until.expr } : {}), cells: cells.map(c => c.expr ?? { kind: 'error', message: c.diagnostics[0]?.message ?? 'invalid expression', ...(c.diagnostics[0] ? { span: c.diagnostics[0].span } : {}) }) },
          read, max, every, readBudget());
      },
    };
  }
}

/**
 * The array inputs (#86) that `names` read, directly or through definitions, in declaration order. Hosts
 * that copy numeric input values (quiz snapshots, numeric-only saved state) use it to refuse what they
 * can't carry, rather than silently evaluating against a default selection.
 */
export function arrayInputsRead(program: Program, names: Iterable<string>): string[] {
  return structuredInputsRead(program, names).filter(name => program.arrays?.has(name));
}

/** Inputs a numeric-only snapshot cannot carry, including reads through individual fields. */
export function structuredInputsRead(program: Program, names: Iterable<string>): string[] {
  if (!program.arrayInputs?.length && !program.recordInputs?.length && !program.textInputs?.length) return [];
  const definitions = new Map(program.definitions.map(d => [d.name, d]));
  const seen = new Set<string>();
  const queue = [...names];
  while (queue.length) {
    const name = queue.pop()!;
    if (seen.has(name)) continue;
    seen.add(name);
    const definition = definitions.get(name);
    if (definition?.kind === 'input' && definition.record) seen.add(definition.record);
    if (name.includes('.')) seen.add(name.slice(0, name.indexOf('.')));
    if (definition) queue.push(...definition.deps);
  }
  return [...(program.arrayInputs ?? []), ...(program.recordInputs ?? []), ...(program.textInputs ?? [])].map(i => i.name).filter(name => seen.has(name));
}

/** A problem with the value of input `name`, naming the input unless the problem starts with its name or a path in it: `"p"`, `"p.t"`, `"p[0]"` (#671). */
const naming = (name: string, problem: string): string =>
  ['"', '.', '['].some(end => problem.startsWith(`"${name}${end}`)) ? problem : `${name}: ${problem}`;

const rank = (part: RowsPart): number => (part === 'from' ? -3 : part === 'next' || part === 'rows' ? -2 : part === 'until' ? -1 : part);
