import { checkConstraint, formatDomain } from './input-constraints.js';
import { checkedValue, inputMembers, writeFields, sameInput, validText } from './record-input.js';
import { builtin, constant, MAX_ARRAY_LENGTH } from './builtins.js';
import { calleeName, shownName } from './internal-names.js';
import { numberText, TEXT_STEPS } from './text.js';
import { DEFAULT_LIMITS, MAX_ARRAY_INPUT_LENGTH, MAX_ARRAY_INPUT_TOTAL, MAX_HOST_ITEMS, MAX_STRING_BYTES, MAX_STRING_RESULT_BYTES, utf8Bytes, type ArrayInput, type ArrayResult, type Expr, type HostArray, type HostRecord, type RecordInput, type InputRecord, type InputArray, type InputValue, type Limits, type NameResult, type NoneResult, type Program, type Result, type ResultArray, type ResultRecord, type ScalarResult, type Span, type UserFunction } from './types.js';

/** `inFunction`: the message already names the function whose body the error is in (#286). */
class EvalError extends Error { constructor(readonly result: Extract<Result, { kind: 'error' }>, readonly inFunction = false) { super(result.message); } }
/** A document name that `expr` reads, for a message. */
const readName = (expr: Node<'ref' | 'arrayRef'>): string => expr.shown ?? shownName(expr.name);
/** For a read of a name, or a call of a function, whose own error is already reported. `name`: as a message shows it. */
const dependsOnError = (name: string, span: Span): EvalError => new EvalError({ kind: 'error', message: `depends on an error in ${name}`, span });

/** @internal The current value of an array input (#86), as evaluation reads it; never returned to hosts. */
export type ArrayRead = { readonly kind: 'array'; readonly items: HostArray };
/**
 * A name's current result; `session.get` fits, so a record-valued name may come back as a record (#333).
 * An array input's value comes back as an `ArrayRead` (#86).
 */
export type Lookup = (name: string) => NameResult | ArrayRead | undefined;

/** The steps of one page's work (#661), shared by the budgets made during it. */
type PageSteps = { used: number; readonly max: number };
let page: PageSteps | undefined;

/**
 * Runs `run`, one render or one update of a page, with a step limit for all the calc work in it together (#661).
 * Each expression keeps its own `maxSteps`; once the page has taken `maxPageSteps`, every further expression is an
 * error. `run` must be synchronous. Called during another page's work, it is part of that work.
 */
export function withinPage<T>(limits: Limits | undefined, run: () => T): T {
  if (page) return run();
  const { maxSteps, maxPageSteps } = limits ?? DEFAULT_LIMITS;
  page = { used: 0, max: maxPageSteps ?? 10 * Math.max(maxSteps, DEFAULT_LIMITS.maxSteps) };
  try { return run(); } finally { page = undefined; }
}

/** The part of the page's steps that its work under way has used, for a host about to start more of it: 1 or more when they are used up, 0 outside `withinPage`. */
export function pageStepsUsed(): number { return page ? page.used / page.max : 0; }

/** A cached plain document array with the exact limits it consumed when evaluated (#481). */
export interface DocumentArrayEntry {
  readonly value: Value;
  readonly steps: number;
  readonly work: number;
  readonly peakDepth: number;
  readonly deps: readonly string[];
  readonly elements: number;
  readonly bytes: number;
}

/** Default cap on elements held in one session's cross-cell document array store (#481). */
export const MAX_STORED_ARRAY_ELEMENTS = 50_000;
/** Default cap on string bytes (2 bytes per UTF-16 code unit) held in one session's array store (#481). */
export const MAX_STORED_ARRAY_BYTES = 1_000_000;

/** Session-level store for computed document arrays shared across settled read evaluations (#481). */
export class DocumentArrayStore {
  private readonly entries = new Map<string, DocumentArrayEntry>();
  private elements = 0;
  private bytes = 0;

  constructor(
    private readonly maxElements = MAX_STORED_ARRAY_ELEMENTS,
    private readonly maxBytes = MAX_STORED_ARRAY_BYTES,
  ) {}

  get(name: string): DocumentArrayEntry | undefined { return this.entries.get(name); }
  has(name: string): boolean { return this.entries.has(name); }
  remaining(): number { return this.maxElements - this.elements; }
  remainingBytes(): number { return this.maxBytes - this.bytes; }

  set(name: string, entry: DocumentArrayEntry): boolean {
    if (this.entries.has(name)) return true;
    if (this.elements + entry.elements > this.maxElements) return false;
    if (this.bytes + entry.bytes > this.maxBytes) return false;
    this.entries.set(name, entry);
    this.elements += entry.elements;
    this.bytes += entry.bytes;
    return true;
  }

  clear(): void {
    this.entries.clear();
    this.elements = 0;
    this.bytes = 0;
  }
}

interface ArrayBuildFrame {
  readonly name: string;
  readonly startDepth: number;
  readonly startUsed: number;
  readonly startWork: number;
  readonly savedPeak: number;
  readonly seen: Set<string>;
  readonly deps: Set<string>;
  tainted: boolean;
}

/** A step budget shared by one evaluation pass. */
export class Budget {
  private used = 0;
  private workUsed = 0;
  /** Current evaluation nesting. The parser bounds one expression's height, but a chain of block locals is resolved recursively (#217). */
  private depth = 0;
  /** Peak nesting reached during the current pass or array build (tracked only when `arrayStore` is set). */
  private peakDepth = 0;
  /**
   * Calls already evaluated at document level in this pass (#351). The live fields of one
   * record-valued definition share one prepared call node, so the call runs once and its lazy
   * record serves every field.
   */
  readonly documentCalls = new WeakMap<Expr, Value>();
  /** Remembers a document-level call evaluated in this pass, and gives its value back. */
  documentCall(expr: Expr, value: Value): Value { this.documentCalls.set(expr, value); return value; }
  /** Document arrays already evaluated in this pass (#376), by name: each reads only document names. */
  readonly documentArrays = new Map<string, Value>();
  /** Remembers a document array evaluated in this pass, and gives it back. */
  documentArray(name: string, value: Value): Value { this.documentArrays.set(name, value); return value; }
  /** Dependencies already paid for by a cached array hit in this pass (#481). */
  private includedArrays?: Set<string>;
  /** Active fresh document-array builds being measured for `arrayStore` (#481). */
  private arrayBuilds?: ArrayBuildFrame[];
  /** Record-valued folds in document scope (#482), computed once per pass: a document record's fields each read the same fold. */
  readonly sharedLoops = new WeakMap<object, Value>();
  private readonly page = page;
  /**
   * `whole` is for a pass over a document's definitions. It counts for the page but the page's limit doesn't stop it:
   * it is one budget for all of them, and its results are kept, so a later update must not find them failed.
   */
  constructor(private readonly max: number, private readonly maxNesting = DEFAULT_LIMITS.maxDepth * 5, private readonly whole = false, readonly metadata = false, private readonly arrayStore?: DocumentArrayStore) {
    if (metadata) this.failedArrays = new Map();
  }
  /**
   * The budget for the constants in a document's input metadata. It is charged the steps really taken, not the most a
   * folded constant could have cost: one budget serves every input, and a bound of 10,000 elements for each list whose
   * length isn't known would use it up in a document that does almost nothing (#676).
   */
  static metadata(max: number, maxNesting: number): Budget { return new Budget(max, maxNesting, true, true); }
  /** A budget of `max` steps for a trial within this one. Its steps count for the page; `spend` them here if it is used. */
  trial(max: number): Budget { return new Budget(max, this.room(), this.whole, this.metadata); }
  /**
   * Document arrays that failed while metadata was read, by name, with their error and the nesting they were read at (#673).
   * Many inputs can read one array, and a long chain of arrays past the nesting limit takes hundreds of steps to fail.
   */
  readonly failedArrays?: Map<string, { error: EvalError; depth: number }>;
  /** Cross-cell session array store for this budget, if enabled and safe for read-only evaluation (#481). */
  store(): DocumentArrayStore | undefined { return this.whole || this.metadata ? undefined : this.arrayStore; }
  hasIncludedArray(name: string): boolean { return !!this.includedArrays?.has(name); }
  fitsNesting(relativePeak: number): boolean { return this.depth + relativePeak <= this.maxNesting; }
  canUseStoredArray(entry: DocumentArrayEntry): boolean {
    if (entry.deps.some(d => this.documentArrays.has(d) || this.includedArrays?.has(d))) return false;
    if (this.own() < entry.steps) return false;
    if (this.page && this.page.used + entry.work > this.page.max) return false;
    return this.depth + entry.peakDepth <= this.maxNesting;
  }
  applyStoredArray(name: string, entry: DocumentArrayEntry): void {
    this.step(entry.steps, entry.work);
    const reached = this.depth + entry.peakDepth;
    if (reached > this.peakDepth) this.peakDepth = reached;
    if (entry.deps.length) {
      this.includedArrays ??= new Set();
      for (const dep of entry.deps) this.includedArrays.add(dep);
    }
    const build = this.arrayBuilds?.at(-1);
    if (build) {
      build.seen.add(name);
      build.deps.add(name);
      for (const dep of entry.deps) { build.seen.add(dep); build.deps.add(dep); }
    }
  }
  recordArrayHit(name: string): void {
    const build = this.arrayBuilds?.at(-1);
    if (build && !build.seen.has(name)) build.tainted = true;
  }
  recordIncludedRead(name: string, relativePeak: number): void {
    const reached = this.depth + relativePeak;
    if (reached > this.peakDepth) this.peakDepth = reached;
    const build = this.arrayBuilds?.at(-1);
    if (build && !build.seen.has(name)) build.tainted = true;
  }
  beginArrayBuild(name: string): ArrayBuildFrame {
    const frame: ArrayBuildFrame = {
      name,
      startDepth: this.depth,
      startUsed: this.used,
      startWork: this.workUsed,
      savedPeak: this.peakDepth,
      seen: new Set(),
      deps: new Set(),
      tainted: false,
    };
    this.peakDepth = this.depth;
    (this.arrayBuilds ??= []).push(frame);
    return frame;
  }
  endArrayBuild(frame: ArrayBuildFrame, succeeded: boolean): { steps: number; work: number; peakDepth: number; deps: readonly string[]; tainted: boolean } | undefined {
    this.arrayBuilds?.pop();
    const peakDepth = this.peakDepth - frame.startDepth;
    this.peakDepth = Math.max(frame.savedPeak, this.peakDepth);
    const parent = this.arrayBuilds?.at(-1);
    if (!succeeded) {
      if (parent) parent.tainted = true;
      return undefined;
    }
    if (parent) {
      if (frame.tainted) parent.tainted = true;
      else {
        parent.seen.add(frame.name);
        parent.deps.add(frame.name);
        for (const s of frame.seen) parent.seen.add(s);
        for (const d of frame.deps) parent.deps.add(d);
      }
    }
    return {
      steps: this.used - frame.startUsed,
      work: this.workUsed - frame.startWork,
      peakDepth,
      deps: [...frame.deps],
      tainted: frame.tainted,
    };
  }
  enter(): void {
    if (++this.depth > this.maxNesting) { this.depth--; throw this.tooDeep(); }
    if (this.arrayStore && this.depth > this.peakDepth) this.peakDepth = this.depth;
  }
  leave(): void { if (this.depth > 0) this.depth--; }
  /** The current nesting, for `overflowed`. */
  nesting(): number { return this.depth; }
  /**
   * The nesting limit's error, for an evaluation that began at nesting `depth` and ran out of JS
   * stack before the limit. The nesting returns to `depth`: an overflow can skip a `leave`.
   */
  overflowed(depth: number): EvalError { this.depth = depth; return this.tooDeep(); }
  private tooDeep(): EvalError { return new EvalError({ kind: 'error', message: `the calculation is nested too deeply (limit ${this.maxNesting})` }); }
  /** Steps of its own that are left, whatever the page has left. */
  own(): number { return this.max - this.used; }
  remaining(): number { return this.page && !this.whole ? Math.min(this.own(), this.page.max - this.page.used) : this.own(); }
  /** Whether the page's steps are used up, so an error may be the page's rather than the expression's own. */
  pageSpent(): boolean { return !!this.page && this.page.used > this.page.max; }
  /** Nesting levels still available. */
  room(): number { return this.maxNesting - this.depth; }
  /** `work`: the steps really taken, when `count` is a bound: what the page and a metadata budget count. */
  step(count = 1, work = count): void {
    const { page } = this;
    if (this.metadata) count = work;
    if (page) {
      // Work this budget refuses isn't done, so it can't use up the page.
      const refused = this.used + count > this.max;
      page.used += refused ? 1 : work;
      if (page.used > page.max && !refused && !this.whole) throw new EvalError({ kind: 'error', message: `the page took too many steps (limit ${page.max})` });
    }
    this.spend(count);
    this.workUsed += work;
  }
  /** Take steps from this budget alone: a trial's, which the page has counted. */
  spend(count: number): void { if ((this.used += count) > this.max) throw new EvalError({ kind: 'error', message: `the calculation took too many steps (limit ${this.max})` }); }
}

/**
 * Whether an exception is the JS engine running out of stack: a RangeError in V8 and JavaScriptCore
 * ("Maximum call stack size exceeded"), an InternalError in SpiderMonkey ("too much recursion").
 * Any other RangeError (an invalid array length, say) is a bug, and is not this.
 */
export function isStackOverflow(e: unknown): boolean {
  return e instanceof Error && (e instanceof RangeError ? /call stack/i.test(e.message) : e.name === 'InternalError' && /recursion/i.test(e.message));
}

/**
 * The calc error an exception stands for, where an entry point catches it: its own, or the nesting
 * limit's when the JS stack ran out before that limit (a host that raised the limit or calls from
 * deep in its own stack, an engine with a small stack). So no evaluation throws for a document that
 * nests too deeply, whatever the stack. `depth` is the nesting at the entry point. Anything else is
 * a bug, and is thrown again.
 */
function calcError(e: unknown, budget: Budget, depth: number): EvalError {
  if (e instanceof EvalError) return e;
  if (isStackOverflow(e)) return budget.overflowed(depth);
  throw e;
}

function finite(x: number, expr: Expr): number {
  if (!Number.isFinite(x)) throw new EvalError({ kind: 'error', message: 'result is not a finite number', span: expr.span });
  return x;
}

/**
 * A block's locals during evaluation: computed when first needed, then reused (#217 D2).
 * A call frame (#275) holds a function's parameters. It has no parent, so a body never sees the
 * caller's locals, and each argument is evaluated in the caller's frame on first use (call by need).
 */
type Frame = { defs: ReadonlyMap<string, Expr>; values: Map<string, Value>; parent?: Frame; call?: { caller: Frame | undefined; fn: UserFunction; expr: Extract<Expr, { kind: 'call' }> } };

/**
 * A record at run time (#316): each field is evaluated where the record was written, on first
 * read, then reused. Records exist only inside one evaluation; bindings expose scalar leaves.
 */
/** `failed`: the error a generated row's field gave when its row was completed (#365), so reading it again doesn't re-evaluate a chain of earlier rows. */
type Cell = { expr: Expr; frame: Frame | undefined; value?: Value; failed?: EvalError };
/** `names`: every field, in written order (the base's first, then fields `with new` added); used by `==` (#327). */
type RecordValue = { cell(name: string): Cell | undefined; names(): string[] };
/**
 * An array (#376), computed in full when it is made: numbers, strings, records (#507), whose fields stay
 * lazy as in any record, or arrays (CALC-NESTED milestone 4c).
 */
type ArrayValue = { readonly items: readonly Value[] };
/**
 * A missing number at run time (#547). A symbol, so it can't be taken for a number, and every test for a scalar
 * (`typeof v !== 'object'`) holds for it.
 */
const NONE: unique symbol = Symbol('none');
/** A number, or a missing one. */
type Maybe = number | typeof NONE;
type Value = Maybe | string | RecordValue | ArrayValue;
/** Record states of fold/scan that hold only evaluated fields (#482): reused, not copied, by the next step. */
const materialized = new WeakSet<RecordValue>();
/** Arrays in fold/scan states whose records are all materialized (CALC-NESTED milestone 4c): reused as they are. */
const materializedArrays = new WeakSet<ArrayValue>();
const isArray = (v: Value): v is ArrayValue => typeof v === 'object' && 'items' in v;
/**
 * Rehydrate a checked input for evaluation. Numeric buffers can be shared directly.
 * Input records have already been evaluated so their cells contain concrete values.
 */
function fromInput(v: HostValue, expr: Expr, budget: Budget): Value {
  if (typeof v !== 'object') return v;
  if (Array.isArray(v) && (!v.length || typeof v[0] === 'number')) return { items: v };
  budget.enter();
  try {
    if (Array.isArray(v)) {
      budget.step(v.length);
      return { items: v.map(item => fromInput(item, expr, budget)) };
    }
    const cells = new Map<string, Cell>();
    for (const [field, item] of Object.entries(v)) {
      budget.step();
      cells.set(field, { expr, frame: undefined, value: fromInput(item, expr, budget) });
    }
    return { names: () => [...cells.keys()], cell: field => cells.get(field) };
  } finally { budget.leave(); }
}

/** The elements of an array value; anything else is a bug in a hand-built tree, reported as an error. */
function items(v: Value, e: Expr): readonly Value[] {
  if (isArray(v)) return v.items;
  throw new EvalError({ kind: 'error', message: 'this is not an array', span: e.span });
}
/** The elements of an array of numbers: `sum`, `mean`, `all`, `any`, `min` and `max` read only these (#507). */
function numbers(v: Value, e: Expr): readonly number[] {
  const xs = items(v, e);
  for (const x of xs) {
    if (typeof x === 'number') continue;
    if (x === NONE) throw missing('an element of this array is missing; leave the missing ones out first, such as for x in … do if not isNone(x) then x', e.span);
    throw new EvalError({ kind: 'error', message: typeof x === 'string' ? 'this array holds strings, not numbers' : isArray(x) ? 'this array holds arrays, not numbers; reduce each one, such as for row in … do sum(row)' : 'this array holds records, not numbers; use a column, such as for r in … do r.field', span: e.span });
  }
  return xs as readonly number[];
}
/** A new array value, within the length limit. */
function array(values: Value[], e: Expr): ArrayValue {
  if (values.length > MAX_ARRAY_LENGTH) throw new EvalError({ kind: 'error', message: `the array would have ${values.length} elements (limit ${MAX_ARRAY_LENGTH})`, span: e.span });
  return { items: values };
}

/**
 * What a `for` body gives for an element it leaves out (#396). The parser allows a skip only as the
 * body's result, so the value only ever reaches the loop below, never an operator or a reader.
 */
const SKIPPED = Object.freeze({ items: [] as Value[] }) as unknown as Value;

/**
 * One level of evaluation: nesting is counted here. A level costs this frame and at most the frame
 * of one function below, and each of those holds only what its kind of node needs. One function
 * with every kind's locals had a frame three times larger: long chains overflowed the JS stack just
 * before the nesting limit, where the frames are not optimized yet. Keep this one free of locals.
 */
function evalExpr(expr: Expr, lookup: Lookup, budget: Budget, frame?: Frame): Value {
  budget.enter();
  try {
    // A folded constant costs its expression what the source could have taken, and the page only this step.
    budget.step(expr.steps ?? 1, expr.steps === 0 ? 0 : 1);
    switch (expr.kind) {
      case 'str':
      case 'num': return expr.value;
      case 'ref': return evalRef(expr, lookup, budget, frame);
      case 'none': return NONE;
      case 'coalesce': return evalCoalesce(expr, lookup, budget, frame);
      case 'neg': return negated(maybe(evalExpr(expr.arg, lookup, budget, frame), expr.arg));
      case 'not': return Number(num(evalExpr(expr.arg, lookup, budget, frame), expr.arg) === 0);
      case 'if': return evalIf(expr, lookup, budget, frame);
      case 'bin':
        switch (expr.op) {
          case '==': case '!=': case 'in': return compare(expr, lookup, budget, frame);
          case 'and': return num(evalExpr(expr.left, lookup, budget, frame), expr.left) === 0 ? 0 : Number(num(evalExpr(expr.right, lookup, budget, frame), expr.right) !== 0);
          case 'or': return num(evalExpr(expr.left, lookup, budget, frame), expr.left) !== 0 ? 1 : Number(num(evalExpr(expr.right, lookup, budget, frame), expr.right) !== 0);
          case '<': case '<=': case '>': case '>=':
            return binary(expr, num(evalExpr(expr.left, lookup, budget, frame), expr.left), num(evalExpr(expr.right, lookup, budget, frame), expr.right));
          default: return arithmetic(expr, maybe(evalExpr(expr.left, lookup, budget, frame), expr.left), maybe(evalExpr(expr.right, lookup, budget, frame), expr.right));
        }
      case 'call':
        if (!expr.target) return expr.fn === 'text' || expr.fn === 'join' ? textCall(expr, lookup, budget, frame) : builtinCall(expr, lookup, budget, frame);
        // At document level a call reads only document names, fixed for the pass: reuse its value.
        return frame ? call(expr, expr.target, lookup, budget, frame)
          : budget.documentCalls.get(expr) ?? budget.documentCall(expr, call(expr, expr.target, lookup, budget, frame));
      // A duplicate local is a parse error; keep the first, as parse() reports the second.
      case 'block': return evalExpr(expr.result, lookup, budget, { defs: blockDefs(expr), values: new Map(), ...(frame ? { parent: frame } : {}) });
      case 'record': return recordOf(expr, frame);
      case 'skip': return SKIPPED;
      case 'index': return evalIndex(expr, lookup, budget, frame);
      case 'arrayRef': return evalArrayRef(expr, lookup, budget);
      case 'array': return evalArray(expr, lookup, budget, frame);
      case 'for': return evalFor(expr, lookup, budget, frame);
      case 'loop': return evalLoop(expr, lookup, budget, frame);
      case 'with': return evalWith(expr, lookup, budget, frame);
      case 'field': return evalField(expr, lookup, budget, frame);
    }
  } finally { budget.leave(); }
}

/** Counts unique elements and string bytes (UTF-16 * 2) in a plain (record-free) array DAG iteratively; returns undefined if any record is present or either limit is exceeded (#481). */
function plainArraySize(v: Value, maxElements: number, maxBytes: number): { elements: number; bytes: number } | undefined {
  if (!isArray(v)) return undefined;
  let elements = 0;
  let bytes = 0;
  const seen = new Set<ArrayValue>([v]);
  const pending: ArrayValue[] = [v];
  while (pending.length) {
    const cur = pending.pop()!;
    elements += cur.items.length;
    if (elements > maxElements) return undefined;
    for (const item of cur.items) {
      if (typeof item === 'string') {
        bytes += item.length * 2;
        if (bytes > maxBytes) return undefined;
      } else if (item !== null && typeof item === 'object') {
        if (!isArray(item)) return undefined;
        if (!seen.has(item)) {
          seen.add(item);
          pending.push(item);
        }
      }
    }
  }
  return { elements, bytes };
}

/** Evaluates a named document array using the per-pass cache and optional session-level store (#481). */
function evalArrayRef(expr: Node<'arrayRef'>, lookup: Lookup, budget: Budget): Value {
  if (!expr.cell.expr) throw dependsOnError(readName(expr), expr.span);
  // A document array is evaluated in document scope, never in the frame of the code reading it.
  if (budget.failedArrays) return metadataArray(expr.name, expr.cell.expr, lookup, budget, budget.failedArrays);
  const done = budget.documentArrays.get(expr.name);
  if (done !== undefined) {
    budget.recordArrayHit(expr.name);
    return done;
  }
  const store = budget.store();
  if (!store) return budget.documentArray(expr.name, evalExpr(expr.cell.expr, lookup, budget));

  // If an enclosing cached array already paid for this dependency, reuse its value at zero extra steps
  // (when it still fits the caller's remaining nesting room).
  const entry = store.get(expr.name);
  if (entry && budget.hasIncludedArray(expr.name) && budget.fitsNesting(entry.peakDepth)) {
    budget.recordIncludedRead(expr.name, entry.peakDepth);
    return budget.documentArray(expr.name, entry.value);
  }
  // Serve from the session store only when no dependency is already cached in this pass and all limits fit.
  if (entry && budget.canUseStoredArray(entry)) {
    budget.applyStoredArray(expr.name, entry);
    return budget.documentArray(expr.name, entry.value);
  }

  const start = budget.beginArrayBuild(expr.name);
  let value: Value;
  try {
    value = evalExpr(expr.cell.expr, lookup, budget);
  } catch (error) {
    budget.endArrayBuild(start, false);
    throw error;
  }
  const built = budget.endArrayBuild(start, true);
  if (built && !entry && !built.tainted && built.deps.every(d => store.has(d))) {
    const remaining = store.remaining();
    const remainingBytes = store.remainingBytes();
    const measured = remaining >= 0 && remainingBytes >= 0 ? plainArraySize(value, remaining, remainingBytes) : undefined;
    if (measured) {
      store.set(expr.name, { value, steps: built.steps, work: built.work, peakDepth: built.peakDepth, deps: built.deps, elements: measured.elements, bytes: measured.bytes });
    }
  }
  return budget.documentArray(expr.name, value);
}

/**
 * A document array read by input metadata: evaluated once, also when it fails (see `Budget.failedArrays`). An array's
 * names are constants here, so it fails the same way each time, with two exceptions. One that nests too deeply may
 * fit where it is read at a lower nesting. It may also fit once an array on the way to the failure has a value,
 * which is then read at once; only such an array has both an earlier error and a value.
 */
function metadataArray(name: string, expr: Expr, lookup: Lookup, budget: Budget, failed: NonNullable<Budget['failedArrays']>): Value {
  const done = budget.documentArrays.get(name);
  if (done !== undefined) return done;
  const before = failed.get(name), depth = budget.nesting();
  if (before && depth >= before.depth) throw before.error;
  let value: Value;
  try { value = evalExpr(expr, lookup, budget); }
  catch (error) {
    // With a used-up budget nothing more is evaluated, so its error can be kept too.
    if (error instanceof EvalError) failed.set(name, { error, depth });
    throw error;
  }
  // The other failures may have been on the way to this one.
  if (before) failed.clear();
  return budget.documentArray(name, value);
}

/**
 * The type checker (#316) proves which values are numbers. Where a name with an error left a type
 * open, evaluation reaches that error first; this is defence in depth, so evaluation never throws.
 */
function num(v: Value, e: Expr): number {
  if (v === NONE) throw missing('this number is missing', e.span);
  if (typeof v !== 'number') throw new EvalError({ kind: 'error', message: typeof v === 'string' ? 'this is a string, not a number' : isArray(v) ? 'this is an array; use sum(…), len(…), mean(…), min(…) or max(…)' : 'this is a record; use one of its fields', span: e.span });
  return v;
}

/** A missing number where a number is needed (#547): analysis reports it first, so this is defence in depth, as in `num`. */
function missing(what: string, span: Span): EvalError {
  return new EvalError({ kind: 'error', message: what, span });
}
/** Where a number may be missing (#547): arithmetic, a built-in's argument, the sides of `??`. */
function maybe(v: Value, e: Expr): Maybe { return v === NONE ? NONE : num(v, e); }
const negated = (v: Maybe): Maybe => (v === NONE ? NONE : -v);
/** Both operands are evaluated, so an error in either is the result; then a missing one makes the result missing. */
function arithmetic(expr: Node<'bin'>, a: Maybe, b: Maybe): Maybe {
  // Dividing by zero is an error whatever is divided (#547).
  if (a === NONE && b === 0 && (expr.op === '/' || expr.op === '%')) return binary(expr, 0, 0);
  return a === NONE || b === NONE ? NONE : binary(expr, a, b);
}

/** fold/scan (#451); a record state since #482. */
function evalLoop(expr: Extract<Expr, { kind: 'loop' }>, lookup: Lookup, budget: Budget, frame: Frame | undefined): Value {
  // A record fold read in document scope is the same value for every field read from it (#514 review).
  if (expr.shared && !frame) {
    let v = budget.sharedLoops.get(expr.shared);
    if (v === undefined) { const { shared: _, ...own } = expr; budget.sharedLoops.set(expr.shared, v = evalExpr(own, lookup, budget)); }
    return v;
  }
  // fold/scan (#451): the state starts at the initial value; each element's body gives the next
  // state. Each element binds the state and the element in a frame of their own.
  // The state is a number, a record (CALC-NESTED milestone 2, #482) or an array (milestone 4c);
  // the type checker keeps it the same type at every step.
  // A record state is strict and materialized: every field is evaluated before the next step,
  // and the state becomes a plain record of those values. So a long loop never builds a chain
  // of pending fields, or of `with` wrappers that each consult the state before (#514 review);
  // the depth stays the same at every step. An error in any field is the loop's error.
  // A state that is already materialized (a step that gives `y` back) is reused as it is; every
  // field copied costs a step, so a large state can't allocate past the budget (#514 review).
  const materialize = (r: RecordValue, path: string, at: Expr): RecordValue => {
    if (materialized.has(r)) return r;
    const fields = new Map<string, Cell>();
    for (const field of r.names()) {
      budget.step();
      let fv: Value;
      try { fv = force(r.cell(field)!, lookup, budget); }
      catch (e) {
        // A nested field's own error carries its full path: the nested call is outside this try.
        if (!(e instanceof EvalError)) throw e;
        throw new EvalError({ ...e.result, message: `the state of ${expr.mode}, field ${path}${field}: ${e.result.message}` }, e.inFunction);
      }
      fields.set(field, { expr: at, frame: undefined, value: typeof fv !== 'object' ? fv : isArray(fv) ? materializeArray(fv, `${path}${field}`, at) : materialize(fv, `${path}${field}.`, at) });
    }
    const names = [...fields.keys()];
    const out: RecordValue = { cell: name => fields.get(name), names: () => [...names] };
    materialized.add(out);
    return out;
  };
  // An array in a state (CALC-NESTED milestones 4b, 4c) is evaluated in full and immutable, so it
  // is shared, not copied; but its records' fields are lazy, and each could read the state before,
  // so records in it are materialized too (#529 review). An array is walked once: one already
  // walked, or one that holds only numbers and arrays of them, is reused as it is.
  const materializeArray = (a: ArrayValue, path: string, at: Expr): ArrayValue => {
    if (materializedArrays.has(a)) return a;
    let items: Value[] | undefined;
    a.items.forEach((x, i) => {
      const y = typeof x !== 'object' ? x : isArray(x) ? materializeArray(x, `${path}[${i}]`, at) : materialize(x, `${path}[${i}].`, at);
      if (y !== x) (items ??= [...a.items])[i] = y;
    });
    const out = items ? { items } : a;
    materializedArrays.add(out);
    return out;
  };
  const stateOf = (v: Value, at: Expr): Value => (typeof v !== 'object' ? v : isArray(v) ? materializeArray(v, '', at) : materialize(v, '', at));
  let state = stateOf(evalExpr(expr.init, lookup, budget, frame), expr.init);
  // Elements are numbers, records (CALC-NESTED milestone 4a) or arrays (4c); a record element's fields stay lazy, as in `for`.
  const source = items(evalExpr(expr.over, lookup, budget, frame), expr.over);
  const out: Value[] = [];
  const defs = new Map<string, Expr>([[expr.state, expr.init], [expr.name, expr.over]]);
  for (const item of source) {
    budget.step();
    const each: Frame = { defs, values: new Map<string, Value>([[expr.state, state], [expr.name, item]]), ...(frame ? { parent: frame } : {}) };
    state = stateOf(evalExpr(expr.body, lookup, budget, each), expr.body);
    if (expr.mode === 'scan') out.push(state);
  }
  return expr.mode === 'scan' ? array(out, expr) : state;
}

type Node<K extends Expr['kind']> = Extract<Expr, { kind: K }>;

function evalRef(expr: Node<'ref'>, lookup: Lookup, budget: Budget, frame: Frame | undefined): Value {
  for (let f = frame; f; f = f.parent) {
    const def = f.defs.get(expr.name);
    if (!def) continue;
    let v = f.values.get(expr.name);
    // A local's expression sees its own block's earlier locals; parse() rejects later and self references.
    // A parameter's argument is the caller's expression, so it is evaluated where the call was written.
    if (v === undefined) f.values.set(expr.name, v = evalExpr(def, lookup, budget, f.call ? f.call.caller : f));
    return v;
  }
  const value = constant(expr.name);
  const r = lookup(expr.name) ?? (value === undefined ? undefined : { kind: 'value' as const, value });
  if (!r) throw new EvalError({ kind: 'error', message: `unknown name "${readName(expr)}"`, span: expr.span });
  if (r.kind === 'error') throw dependsOnError(readName(expr), expr.span);
  // The parser reads a record name through its fields; only a hand-built tree gets here.
  if (r.kind === 'record') throw new EvalError({ kind: 'error', message: `"${readName(expr)}" is a record { ${r.fields.join(', ')} }; use one of its fields`, span: expr.span });
  if (r.kind === 'none') return NONE;
  // An array name never comes back computed here: only an array input's own value does (#86), and it holds no null.
  if (r.kind === 'array') return fromInput(r.items as HostArray, expr, budget);
  return r.value;
}

/** `a ?? b` (#547): only a missing left side needs the right one. An error in the left side stays an error. */
function evalCoalesce(expr: Node<'coalesce'>, lookup: Lookup, budget: Budget, frame: Frame | undefined): Value {
  const left = maybe(evalExpr(expr.left, lookup, budget, frame), expr.left);
  return left === NONE ? maybe(evalExpr(expr.right, lookup, budget, frame), expr.right) : left;
}

function evalIf(expr: Node<'if'>, lookup: Lookup, budget: Budget, frame: Frame | undefined): Value {
  for (let i = 0; i < expr.args.length - 1; i += 2) {
    if (num(evalExpr(expr.args[i]!, lookup, budget, frame), expr.args[i]!) !== 0) return evalExpr(expr.args[i + 1]!, lookup, budget, frame);
  }
  return evalExpr(expr.args[expr.args.length - 1]!, lookup, budget, frame);
}

/** `==`, `!=` and `in`, which also take strings, records and arrays. */
function compare(expr: Node<'bin'>, lookup: Lookup, budget: Budget, frame: Frame | undefined): number {
  // Records compare structurally (#327); the type checker makes both sides the same type.
  if (expr.op === '==' || expr.op === '!=') {
    const l = evalExpr(expr.left, lookup, budget, frame), r = evalExpr(expr.right, lookup, budget, frame);
    if (typeof l === 'number' && typeof r === 'number') return binary(expr, l, r);
    const same = equal(l, r, expr, lookup, budget);
    return Number(expr.op === '==' ? same : !same);
  }
  // Membership (#423) is `==` against each element in turn, through the same comparison: the
  // left side first, then the array; each element compared costs a step, and the first match
  // ends it. An error in the left side, the array, or an element compared before a match is the result.
  const l = evalExpr(expr.left, lookup, budget, frame);
  for (const x of items(evalExpr(expr.right, lookup, budget, frame), expr.right)) {
    budget.step();
    if (typeof l === 'number' && typeof x === 'number' ? l === x : equal(l, x, expr, lookup, budget)) return 1;
  }
  return 0;
}

/** `text(value, format)` and `join(a, b, …)` (#551): a step per character of the result, and more for formatting. */
function textCall(expr: Node<'call'>, lookup: Lookup, budget: Budget, frame: Frame | undefined): Value {
  if (expr.fn === 'text') {
    if (expr.args.length !== 2) return builtinCall(expr, lookup, budget, frame);
    const value = num(evalExpr(expr.args[0]!, lookup, budget, frame), expr.args[0]!);
    budget.step(TEXT_STEPS);
    const text = numberText(value, expr);
    if (text === undefined) return builtinCall(expr, lookup, budget, frame);
    budget.step(text.length);
    return text;
  }
  const parts: string[] = [];
  let units = 0;
  for (const e of expr.args) {
    const v = evalExpr(e, lookup, budget, frame);
    if (typeof v !== 'string') throw new EvalError({ kind: 'error', message: 'join takes strings', span: e.span });
    parts.push(v);
    units += v.length;
  }
  // Checked before anything is built. A UTF-16 unit takes at least a byte, so counting bytes is bounded work too.
  if (units <= MAX_STRING_BYTES) budget.step(units);
  if (units > MAX_STRING_BYTES || parts.reduce((n, p) => n + utf8Bytes(p), 0) > MAX_STRING_BYTES)
    throw new EvalError({ kind: 'error', message: `the joined text is too long (limit ${MAX_STRING_BYTES} UTF-8 bytes)`, span: expr.span });
  return parts.join('');
}

/** A call that is not to a user function: a built-in, or a name that is not a function. */
function builtinCall(expr: Node<'call'>, lookup: Lookup, budget: Budget, frame: Frame | undefined): Value {
  // Arrays (#376): range makes one; sum, len, mean, all, any, and min/max of one argument, read one.
  if (expr.fn === 'range' && expr.args.length === 2) {
    const from = num(evalExpr(expr.args[0]!, lookup, budget, frame), expr.args[0]!), to = num(evalExpr(expr.args[1]!, lookup, budget, frame), expr.args[1]!);
    if (!Number.isInteger(from) || !Number.isInteger(to)) throw new EvalError({ kind: 'error', message: `range needs whole numbers, got ${from} and ${to}`, span: expr.span });
    const length = Math.max(0, to - from + 1);
    if (length > MAX_ARRAY_LENGTH) throw new EvalError({ kind: 'error', message: `range(${from}, ${to}) would have ${length} elements (limit ${MAX_ARRAY_LENGTH})`, span: expr.span });
    budget.step(length);
    return array(Array.from({ length }, (_, i) => from + i), expr);
  }
  if ((expr.fn === 'sum' || expr.fn === 'len' || expr.fn === 'mean' || expr.fn === 'all' || expr.fn === 'any') && expr.args.length === 1) {
    const all = items(evalExpr(expr.args[0]!, lookup, budget, frame), expr.args[0]!);
    budget.step(all.length);
    if (expr.fn === 'len') return all.length;
    const xs = numbers({ items: all }, expr.args[0]!);
    // Quantifiers (#699): the array is already built, and truth is "not 0", as in a condition. all([]) is 1, any([]) is 0.
    if (expr.fn === 'all') return Number(xs.every(x => x !== 0));
    if (expr.fn === 'any') return Number(xs.some(x => x !== 0));
    if (expr.fn === 'mean' && !xs.length) throw new EvalError({ kind: 'error', message: 'mean of an empty array', span: expr.span });
    let total = 0;
    for (const x of xs) total += x;
    return finite(expr.fn === 'mean' ? total / xs.length : total, expr);
  }
  if ((expr.fn === 'min' || expr.fn === 'max') && expr.args.length === 1) {
    const only = evalExpr(expr.args[0]!, lookup, budget, frame);
    if (typeof only !== 'number' && isArray(only)) {
      const xs = numbers(only, expr.args[0]!);
      budget.step(xs.length);
      if (!xs.length) throw new EvalError({ kind: 'error', message: `${expr.fn} of an empty array`, span: expr.span });
      return expr.fn === 'min' ? Math.min(...xs) : Math.max(...xs);
    }
    return maybe(only, expr.args[0]!);
  }
  if (expr.fn === 'isNone' && expr.args.length === 1) return Number(maybe(evalExpr(expr.args[0]!, lookup, budget, frame), expr.args[0]!) === NONE);
  const b = builtin(expr.fn);
  if (!b) {
    // A call to a function whose definition has an error (#275) carries that error.
    if (lookup(expr.fn)?.kind === 'error') throw dependsOnError(expr.shown ?? calleeName(expr), expr.span);
    throw new EvalError({ kind: 'error', message: `unknown function "${calleeName(expr)}"`, span: expr.span });
  }
  // Every argument is evaluated, so an error in any is the result; then a missing one makes the result missing (#547).
  const args: number[] = [];
  let none = false;
  for (const e of expr.args) {
    const v = maybe(evalExpr(e, lookup, budget, frame), e);
    if (v === NONE) none = true; else args.push(v);
  }
  if (none) return NONE;
  const r = b.fn(args);
  if (typeof r === 'string') throw new EvalError({ kind: 'error', message: r, span: expr.span });
  return finite(r, expr);
}

/**
 * A node's names and their expressions, listed once: entering a block, calling a function or making a record is one
 * step, however many names it has (#661).
 */
const namesOf = new WeakMap<Expr, ReadonlyMap<string, Expr>>();
function named(expr: Expr, list: () => Iterable<readonly [string, Expr]>): ReadonlyMap<string, Expr> {
  let names = namesOf.get(expr);
  if (!names) namesOf.set(expr, names = new Map(list()));
  return names;
}

function blockDefs(expr: Node<'block'>): ReadonlyMap<string, Expr> {
  return named(expr, function* () {
    const seen = new Set<string>();
    for (const d of expr.defs) if (!seen.has(d.name)) { seen.add(d.name); yield [d.name, d.expr]; }
  });
}

function recordOf(expr: Node<'record'>, frame: Frame | undefined): RecordValue {
  const fields = named(expr, () => expr.fields.map(f => [f.name, f.expr] as const));
  const cells = new Map<string, Cell>();
  return {
    cell: name => {
      const field = fields.get(name);
      let cell = cells.get(name);
      if (field && !cell) cells.set(name, cell = { expr: field, frame });
      return cell;
    },
    names: () => [...fields.keys()],
  };
}

function evalIndex(expr: Node<'index'>, lookup: Lookup, budget: Budget, frame: Frame | undefined): Value {
  // Indexes run from 0 (#406); anything else is an error value at the index.
  const list = items(evalExpr(expr.of, lookup, budget, frame), expr.of);
  const i = num(evalExpr(expr.index, lookup, budget, frame), expr.index);
  if (!Number.isInteger(i)) throw new EvalError({ kind: 'error', message: `an index must be a whole number, got ${i}`, span: expr.index.span });
  if (i < 0 || i >= list.length)
    throw new EvalError({ kind: 'error', message: list.length ? `index ${i} is outside the array: it has ${list.length} element${list.length === 1 ? '' : 's'}, indexes 0 to ${list.length - 1}` : `index ${i} is outside the array: it is empty`, span: expr.index.span });
  return list[i]!;
}

function evalArray(expr: Node<'array'>, lookup: Lookup, budget: Budget, frame: Frame | undefined): Value {
  // Elements are numbers or records (#507); a record's fields stay lazy.
  budget.step(expr.items.length);
  const out: Value[] = [];
  for (const item of expr.items) out.push(evalExpr(item, lookup, budget, frame));
  return array(out, expr);
}

function evalFor(expr: Node<'for'>, lookup: Lookup, budget: Budget, frame: Frame | undefined): Value {
  // Each element binds the name in a frame of its own; the filter and the body see it (#376).
  const source = items(evalExpr(expr.source, lookup, budget, frame), expr.source);
  const out: Value[] = [];
  const defs = new Map<string, Expr>([[expr.name, expr.source]]);
  for (const item of source) {
    budget.step();
    const each: Frame = { defs, values: new Map([[expr.name, item]]), ...(frame ? { parent: frame } : {}) };
    if (expr.filter && num(evalExpr(expr.filter, lookup, budget, each), expr.filter) === 0) continue;
    const v = evalExpr(expr.body, lookup, budget, each);
    // An element is a number, a record (#507) or an array (CALC-NESTED milestone 4c).
    if (v !== SKIPPED) out.push(v);
  }
  return array(out, expr);
}

function evalWith(expr: Node<'with'>, lookup: Lookup, budget: Budget, frame: Frame | undefined): Value {
  // Each side is evaluated only when a field it supplies is read, like every other part of a
  // record (#323). The derived record shares the base's cells, so an unchanged field is
  // evaluated at most once.
  const side = (x: Expr): (() => RecordValue) => {
    let v: RecordValue | undefined;
    return () => {
      if (v) return v;
      let r: Value;
      try { r = evalExpr(x, lookup, budget, frame); }
      catch (e) { throw inFrame(e, frame); }
      if (typeof r !== 'object' || isArray(r)) throw new EvalError({ kind: 'error', message: 'this is not a record', span: x.span });
      return (v = r);
    };
  };
  const base = side(expr.base), rec = side(expr.rec);
  const names = expr.names ? new Set(expr.names) : undefined;
  return {
    cell: name => (names ? (names.has(name) ? rec().cell(name) : base().cell(name)) : rec().cell(name) ?? base().cell(name)),
    // The fields are known from the types unless the base is an open parameter: then ask the base.
    names: () => {
      if (expr.all) return [...expr.all];
      const all = base().names();
      for (const n of names ?? rec().names()) if (!all.includes(n)) all.push(n);
      return all;
    },
  };
}

function evalField(expr: Node<'field'>, lookup: Lookup, budget: Budget, frame: Frame | undefined): Value {
  const of = evalExpr(expr.of, lookup, budget, frame);
  const field = typeof of !== 'object' || isArray(of) ? undefined : of.cell(expr.name);
  if (!field) throw new EvalError({ kind: 'error', message: typeof of !== 'object' ? `this is a ${typeof of === 'string' ? 'string' : 'number'}, not a record, so it has no field "${expr.name}"` : isArray(of) ? `this is an array, not a record, so it has no field "${expr.name}"` : `the record has no field "${expr.name}"`, span: expr.nameSpan });
  return force(field, lookup, budget);
}

const within = (span: Span | undefined, outer: Span): boolean =>
  !!span && span.block === outer.block && span.start >= outer.start && span.end <= outer.end;

/** Call a user function (#275): bind the parameters lazily and evaluate the body in its own scope. */
function call(expr: Extract<Expr, { kind: 'call' }>, fn: UserFunction, lookup: Lookup, budget: Budget, caller: Frame | undefined): Value {
  // parse() checks arity; a mismatch here is a bug in a hand-built tree, never silent.
  if (expr.args.length !== fn.binders.length) throw new EvalError({ kind: 'error', message: `${calleeName(expr)} takes ${fn.binders.length} argument${fn.binders.length === 1 ? '' : 's'}, got ${expr.args.length}`, span: expr.span });
  const defs = named(expr, () => fn.binders.map((p, i) => [p, expr.args[i]!] as const));
  try {
    return evalExpr(fn.body, lookup, budget, { defs, values: new Map(), call: { caller, fn, expr } });
  } catch (e) {
    throw inFunction(e, fn, expr);
  }
}

/**
 * A field's value, evaluated on first read where the record was written. A field of a function's
 * result may be read after the call returned: an error in it still names that function and call.
 */
function force(cell: Cell, lookup: Lookup, budget: Budget): Value {
  if (cell.failed) throw cell.failed;
  if (cell.value === undefined) {
    try { cell.value = evalExpr(cell.expr, lookup, budget, cell.frame); }
    catch (e) { throw inFrame(e, cell.frame); }
  }
  return cell.value;
}

/**
 * Structural equality (R7, #327): the same fields, each equal. Every field of both sides is
 * read, in the left side's written order, even after a difference, so an error in any field is
 * reported. Each field compared costs a step.
 * Arrays (#507) compare by length first: different lengths are not equal, and no element is read.
 * Equal lengths compare every element in order, even after a difference, each costing a step.
 */
function equal(a: Value, b: Value, expr: Expr, lookup: Lookup, budget: Budget): boolean {
  if (a === NONE || b === NONE) throw missing('a missing number can\'t be compared; use isNone(…) or ?? first', expr.span);
  if (typeof a === 'string' || typeof b === 'string') {
    if (typeof a !== 'string' || typeof b !== 'string')
      throw new EvalError({ kind: 'error', message: 'a string can only be compared with a string', span: expr.span });
    // Charge both UTF-16 lengths before comparing, independent of common prefix or interning.
    budget.step(a.length + b.length);
    return a === b;
  }
  if (isArray(a) && isArray(b)) {
    budget.step();
    if (a.items.length !== b.items.length) return false;
    budget.enter();
    try {
      let same = true;
      for (let i = 0; i < a.items.length; i++) {
        budget.step();
        const l = a.items[i]!, r = b.items[i]!;
        if (typeof l === 'number' && typeof r === 'number' ? l !== r : !equal(l, r, expr, lookup, budget)) same = false;
      }
      return same;
    } finally { budget.leave(); }
  }
  if (isArray(a) || isArray(b)) throw new EvalError({ kind: 'error', message: 'an array can only be compared with an array', span: expr.span });
  if (typeof a === 'number' || typeof b === 'number') {
    if (typeof a === 'number' && typeof b === 'number') return a === b;
    throw new EvalError({ kind: 'error', message: 'a record can\'t be compared with a number', span: expr.span });
  }
  budget.enter();
  try {
    const names = a.names();
    const other = b.names();
    if (names.length !== other.length || other.some(n => !names.includes(n)))
      throw new EvalError({ kind: 'error', message: 'records with different fields can\'t be compared', span: expr.span });
    let same = true;
    for (const name of names) {
      budget.step();
      const l = force(a.cell(name)!, lookup, budget), r = force(b.cell(name)!, lookup, budget);
      if (!equal(l, r, expr, lookup, budget)) same = false;
    }
    return same;
  } finally { budget.leave(); }
}

/** An error in code written in `frame`, evaluated later (a lazy field or side): it names the frame's function, as inside the call. */
function inFrame(e: unknown, frame: Frame | undefined): unknown {
  let f = frame;
  while (f && !f.call) f = f.parent;
  return f?.call ? inFunction(e, f.call.fn, f.call.expr) : e;
}

/**
 * An error inside a function's body says which call reached it: the call's line when it is in a
 * calc block, its module when that is a host's (#783), otherwise (a binding, shown where the call is)
 * only the function (#286). Errors in the arguments are the caller's own. The innermost function
 * names it, once.
 */
function inFunction(e: unknown, fn: UserFunction, expr: Extract<Expr, { kind: 'call' }>): unknown {
  if (e instanceof EvalError && !e.inFunction && within(e.result.span, fn.span))
    return new EvalError({ ...e.result, message: `${e.result.message} (in ${calleeName(expr)}${expr.site === undefined ? '' : typeof expr.site === 'string' ? `, called in module ${expr.site}` : `, called on line ${expr.site}`})` }, true);
  return e;
}

function binary(expr: Extract<Expr, { kind: 'bin' }>, a: number, b: number): number {
  switch (expr.op) {
    case '==': return Number(a === b);
    case '!=': return Number(a !== b);
    case '<': return Number(a < b);
    case '<=': return Number(a <= b);
    case '>': return Number(a > b);
    case '>=': return Number(a >= b);
    case 'and': return Number(a !== 0 && b !== 0);
    case 'or': return Number(a !== 0 || b !== 0);
    case '+': return finite(a + b, expr);
    case '-': return finite(a - b, expr);
    case '*': return finite(a * b, expr);
    case '/':
      if (b === 0) throw new EvalError({ kind: 'error', message: 'division by zero', span: expr.span });
      return finite(a / b, expr);
    case '%':
      if (b === 0) throw new EvalError({ kind: 'error', message: 'remainder of division by zero', span: expr.span });
      return finite(a % b, expr);
    case '^': {
      const r = a ** b;
      if (Number.isNaN(r)) throw new EvalError({ kind: 'error', message: 'a negative number to a fractional power', span: expr.span });
      return finite(r, expr);
    }
    // Membership is evaluated over the array before this (#423); a number on the right is a bug in a hand-built tree.
    case 'in': throw new EvalError({ kind: 'error', message: 'in needs an array on the right', span: expr.right.span });
  }
}

/** Evaluate one expression. Never throws for calc errors; returns an error result instead. A missing number (#547) gives `{ kind: 'none' }`. */
export function evaluateExpr(expr: Expr, lookup: Lookup, budget = new Budget(DEFAULT_LIMITS.maxSteps)): Result | NoneResult {
  const result = evaluateDisplay(expr, lookup, budget);
  return result.kind === 'string' ? { kind: 'error', message: 'this is a string, not a number', span: expr.span } : result;
}

/** Evaluate a scalar binding. Strings remain opaque text and are never coerced to numbers. */
export function evaluateDisplay(expr: Expr, lookup: Lookup, budget = new Budget(DEFAULT_LIMITS.maxSteps)): ScalarResult {
  const depth = budget.nesting();
  try {
    // A tight budget, a nesting limit the source might reach (#275), or a failed name: evaluate the original.
    if (expr.source && (budget.own() < (expr.sourceCost ?? Infinity) || budget.room() < (expr.sourceDepth ?? 0) || expr.guards?.some(name => lookup(name)?.kind === 'error'))) expr = expr.source;
    const value = evalExpr(expr, lookup, budget);
    if (typeof value === 'string') return { kind: 'string', value };
    if (value === NONE) return { kind: 'none' };
    if (typeof value !== 'number') return { kind: 'error', message: 'the result is a record; use one of its fields', span: expr.span };
    return { kind: 'value', value };
  } catch (e) {
    return calcError(e, budget, depth).result;
  }
}

/**
 * Evaluate an array-valued expression for a host (#406): its elements, frozen, or an error result.
 * `element`: what the array's type holds, strings, records (#507, also `true`) or arrays (CALC-NESTED
 * milestone 4c), so its result has that form even when it is empty; left out, an array of numbers
 * (or of whatever its first element is).
 */
export function evaluateArray(expr: Expr, lookup: Lookup, budget = new Budget(DEFAULT_LIMITS.maxSteps), name = 'the array', element: boolean | 'record' | 'array' | 'string' = false): ArrayResult | Extract<Result, { kind: 'error' }> {
  const depth = budget.nesting();
  try {
    const value = evalExpr(expr, lookup, budget);
    if (!isArray(value)) return { kind: 'error', message: 'this is not an array', span: expr.span };
    // An array of numbers; a missing one (#547) is null for a host.
    if (!element && value.items.every(x => typeof x === 'number' || x === NONE)) return Object.freeze({ kind: 'array' as const, items: Object.freeze((value.items as readonly Maybe[]).map(x => (x === NONE ? null : x))) });
    const kind = element === 'string' || (!element && typeof value.items[0] === 'string') ? 'string'
      : element === 'array' || (!element && isArray(value.items[0]!)) ? 'array' : 'record';
    // An array of records (#507) or of arrays (milestone 4c): every field is evaluated, and every node written is counted.
    const count = { n: 1, bytes: 0 };
    const items = value.items.map((x, i) => {
      const item = hostValue(x, `${name}[${i}]`, expr, lookup, budget, count);
      if (typeof item === 'number' || item === null || (typeof item === 'string') !== (kind === 'string') || Array.isArray(item) !== (kind === 'array')) throw new EvalError({ kind: 'error', message: 'the elements of an array have one type', span: expr.span });
      return item;
    });
    if (kind === 'string') return Object.freeze({ kind: 'array' as const, element: 'string' as const, items: Object.freeze(items as string[]) });
    if (kind === 'array') return Object.freeze({ kind: 'array' as const, element: 'array' as const, items: Object.freeze(items as ResultArray[]) });
    return Object.freeze({ kind: 'array' as const, element: 'record' as const, items: Object.freeze(items as ResultRecord[]) });
  } catch (e) {
    return calcError(e, budget, depth).result;
  }
}

// Charge each appearance, including repeated references to the same immutable string.
function accountText(text: string, expr: Expr, budget: Budget, used: number): number {
  const bytes = utf8Bytes(text);
  budget.step(bytes);
  if (used + bytes > MAX_STRING_RESULT_BYTES)
    throw new EvalError({ kind: 'error', message: `the result has too much text (limit ${MAX_STRING_RESULT_BYTES} UTF-8 bytes)`, span: expr.span });
  return bytes;
}

/**
 * A value as a host sees it (#507): a scalar, a frozen plain object of a record's fields in
 * written order, every field evaluated, or a frozen array (a record field or an array element that holds one, milestones
 * 4b, 4c). Each node written (a scalar, an array, a record, a field) costs a step
 * and counts toward MAX_HOST_ITEMS; a shared part is written, and counted, each time it occurs. An
 * error in a field is the result, naming where it is (`rows[3].bal: …`). A missing number (#547) is null, or
 * with `count.present` (what an action writes to inputs) an error.
 */
type HostValue = number | string | HostRecord | HostArray;
type HostResult = number | string | null | ResultRecord | ResultArray;
function hostValue(v: Value, place: string, expr: Expr, lookup: Lookup, budget: Budget, count: { n: number; bytes: number; present?: true }): HostResult {
  if (++count.n > MAX_HOST_ITEMS) throw new EvalError({ kind: 'error', message: `the array is too large to show: more than ${MAX_HOST_ITEMS} numbers, records and fields`, span: expr.span });
  budget.step();
  if (typeof v === 'number') return v;
  if (v === NONE) {
    if (count.present) throw missing(`${place} is missing, and an input needs a value`, expr.span);
    return null;
  }
  if (typeof v === 'string') {
    count.bytes += accountText(v, expr, budget, count.bytes);
    return v;
  }
  // An array in a record field (CALC-NESTED milestone 4b): a frozen array, each element a node of its own.
  if (isArray(v)) {
    budget.enter();
    try { return Object.freeze(v.items.map((x, i) => hostValue(x, `${place}[${i}]`, expr, lookup, budget, count))) as ResultArray; }
    finally { budget.leave(); }
  }
  const out = {};
  budget.enter();
  try {
    for (const field of v.names()) {
      if (++count.n > MAX_HOST_ITEMS) throw new EvalError({ kind: 'error', message: `the array is too large to show: more than ${MAX_HOST_ITEMS} numbers, records and fields`, span: expr.span });
      budget.step();
      let fv: Value;
      try { fv = force(v.cell(field)!, lookup, budget); }
      catch (e) {
        if (!(e instanceof EvalError)) throw e;
        throw new EvalError({ ...e.result, message: `${place}.${field}: ${e.result.message}` }, e.inFunction);
      }
      // defineProperty, so a field named like an Object.prototype member stays an own field.
      Object.defineProperty(out, field, { value: hostValue(fv, `${place}.${field}`, expr, lookup, budget, count), enumerable: true });
    }
  } finally { budget.leave(); }
  return Object.freeze(out) as ResultRecord;
}

/** @internal Materialize a checked record once. All output fields must succeed before a write. */
export function evaluateChanges(expr: Expr, lookup: Lookup, budget: Budget, edit?: InputValue, guard?: { condition: Expr; message: string }): ReadonlyMap<string, InputValue> | string {
  const depth = budget.nesting();
  try {
    let frame: Frame | undefined;
    if (edit !== undefined) {
      const cell: Cell = { expr, frame: undefined, value: fromInput(edit, expr, budget) };
      const event: RecordValue = { names: () => ['value'], cell: name => name === 'value' ? cell : undefined };
      frame = { defs: new Map([['event', expr]]), values: new Map([['event', event]]) };
    }
    // The guard and action share the same event, committed state and step budget.
    if (guard && num(evalExpr(guard.condition, lookup, budget, frame), guard.condition) === 0) return guard.message;
    const record = evalExpr(expr, lookup, budget, frame);
    if (typeof record !== 'object' || isArray(record)) return 'apply needs a record of input values';
    const result = hostValue(record, 'apply', expr, lookup, budget, { n: 0, bytes: 0, present: true });
    // checkApply has already checked the shape. Never use a field as a property on a mutable object.
    return new Map(Object.entries(result as InputRecord) as [string, InputValue][]);
  } catch (e) {
    return calcError(e, budget, depth).result.message;
  }
}

/** Check a reader-supplied value for an input. Returns an error message, or undefined if it's acceptable. */
export function checkInputValue(program: Program, name: string, value: InputValue): string | undefined {
  const structured = program.arrayInputs?.find(d => d.name === name) ?? program.recordInputs?.find(d => d.name === name);
  if (structured) {
    const v = canonicalStructuredInput(structured, value);
    return typeof v === 'string' ? v : undefined;
  }
  const text = program.textInputs?.find(d => d.name === name);
  if (text) {
    if (!validText(value)) return `"${name}" takes a valid string of up to 4096 UTF-8 bytes`;
    if (text.choices && !text.choices.includes(value)) return `"${name}" is outside its string domain`;
    return text.constraint && checkConstraint(name, value, text.constraint);
  }
  const def = program.inputs.find(d => d.name === name);
  if (!def) return `"${name}" is not an input`;
  if (typeof value !== 'number') return `"${name}" takes a number, not ${(value as unknown) === null ? 'a missing one' : typeof value === 'string' ? 'a string' : Array.isArray(value) ? 'an array' : 'a record'}`;
  if (!Number.isFinite(value)) return 'enter a number';
  // A finite domain (#566) admits only its listed values; its range is just their hull.
  if (def.domain) return def.domain.includes(value) ? undefined : `choose one of ${formatDomain(def.domain)}`;
  if (def.range && (value < def.range.min || value > def.range.max)) return `enter a number from ${def.range.min} to ${def.range.max}`;
  return undefined;
}

/**
 * @internal The canonical value of an array input (#86) for an untrusted host value: a new frozen array
 * in supplied order unless a host binding says otherwise, with -0 as 0, or why it is rejected. Only `Array.isArray`, `length`
 * and indexing are used, never the value's own methods, and the length is checked before any member is
 * read. A member that is not a finite number (a hole included), one outside the
 * range, or too many members rejects the whole value; nothing is silently dropped.
 */
function numericInputArray(input: ArrayInput, value: unknown): readonly number[] | string {
  const malformed = `"${input.name}" takes an array of numbers`;
  const out: number[] = [];
  // A Proxy passes Array.isArray and can throw from any read: that is a malformed value, never an exception.
  try {
    if (!Array.isArray(value)) return malformed;
    const length: unknown = value.length;
    if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0 || length > MAX_ARRAY_INPUT_LENGTH) return `choose at most ${MAX_ARRAY_INPUT_LENGTH} values`;
    for (let i = 0; i < length; i++) {
      const v: unknown = value[i];
      if (typeof v !== 'number' || !Number.isFinite(v)) return 'each value must be a finite number';
      out.push(v === 0 ? 0 : v);
    }
  } catch {
    return malformed;
  }
  const problem = input.normalize?.(out);
  if (problem) return problem.message;
  const range = input.range;
  if (input.domain) { for (const v of out) if (!input.domain.includes(v)) return `choose values from ${formatDomain(input.domain)}`; }
  else if (range) for (const v of out) if (v < range.min || v > range.max) return `choose values from ${range.min} to ${range.max}`;
  return Object.freeze(out);
}

// Use one validator for controller events, whole-record actions, direct writes and snapshots.
export function canonicalStructuredInput(input: ArrayInput | RecordInput, value: unknown): InputArray | InputRecord | string {
  const type = 'shape' in input ? input.shape : input.type ?? 'array';
  const v = !('shape' in input) && type === 'array'
    ? numericInputArray(input, value) : checkedValue(input.name, type, value);
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return `"${input.name}" takes an array or record`;
  if (!('shape' in input) && input.choices && (v as readonly string[]).some(item => !input.choices!.includes(item)))
    return `"${input.name}" includes a value outside its string domain`;
  if ('shape' in input && input.choices && !input.choices.some(choice => sameInput(choice, v)))
    return `"${input.name}" is outside its record domain`;
  const error = input.constraint && checkConstraint(input.name, v, input.constraint);
  if (error) return error;
  if (!('shape' in input) && type === 'strings' && input.normalize?.strings) {
    const items = [...v as readonly string[]];
    return input.normalize.strings(items)?.message ?? Object.freeze(items);
  }
  return v;
}

/**
 * Restore entries independently, retaining defaults for malformed values. When the final
 * snapshot exceeds the document cap, drop growing entries from the end. Preserve space
 * released by shrinking entries even if they appear after the entries that grow.
 */
export function canonicalStructuredInputs(program: Program, values: ReadonlyMap<string, unknown>,
  accept: (name: string, value: InputArray | InputRecord) => boolean = () => true): Map<string, InputArray | InputRecord> {
  const inputs = [...program.arrayInputs ?? [], ...program.recordInputs ?? []];
  const accepted = new Map<string, InputArray | InputRecord>();
  let total = inputs.reduce((n, input) => n + inputMembers(input.default), 0);
  let growth = 0;
  const increases: [string, number][] = [];
  for (const input of inputs) {
    if (!values.has(input.name)) continue;
    const v = canonicalStructuredInput(input, values.get(input.name));
    if (typeof v === 'string' || !accept(input.name, v)) continue;
    const delta = inputMembers(v) - inputMembers(input.default);
    if (delta > 0) {
      // Even if all remaining defaults shrink to zero, this prefix cannot fit.
      if ((growth += delta) > MAX_ARRAY_INPUT_TOTAL) continue;
      increases.push([input.name, delta]);
    }
    total += delta;
    accepted.set(input.name, v);
  }
  while (total > MAX_ARRAY_INPUT_TOTAL && increases.length) {
    const [name, delta] = increases.pop()!;
    accepted.delete(name);
    total -= delta;
  }
  return accepted;
}

/** Compatibility helper for hosts that only restore flat numeric arrays. */
export function canonicalArrayInputs(program: Program, values: ReadonlyMap<string, unknown>,
  accept: (name: string, value: readonly number[]) => boolean = () => true): Map<string, readonly number[]> {
  const numeric = new Set(program.arrayInputs?.filter(i => !i.type || i.type === 'array').map(i => i.name));
  return canonicalStructuredInputs(program, values, (name, v) =>
    numeric.has(name) && accept(name, v as readonly number[])) as Map<string, readonly number[]>;
}

/** Use the original graph when a host budget could affect constant definitions. */
export function evaluationProgram(program: Program, limits: Limits): Program {
  const bound = program.definitions.reduce((n, d) => n + (d.kind === 'value' ? d.expr.sourceCost ?? limits.maxSteps + 1 : 0), 0);
  return program.source && limits.maxSteps < bound ? program.source : program;
}

/**
 * Evaluate a whole program. `values` overrides input defaults (invalid overrides are ignored).
 * Returns a result for every defined name, including broken ones.
 */
export function evaluate(program: Program, values: ReadonlyMap<string, InputValue> = new Map(), limits: Limits = DEFAULT_LIMITS): Map<string, ScalarResult> {
  program = evaluationProgram(program, limits);
  const results = new Map<string, ScalarResult>();
  for (const [name, d] of program.broken) results.set(name, { kind: 'error', message: d.message, span: d.span });
  const budget = new Budget(limits.maxSteps, limits.maxDepth * 5, true);
  const accepted = canonicalStructuredInputs(program, values);
  const arrays = new Map<string, InputArray>();
  for (const input of program.arrayInputs ?? []) arrays.set(input.name, (accepted.get(input.name) ?? input.default) as InputArray);
  const fields = new Map<string, number | string>();
  for (const input of program.recordInputs ?? []) {
    writeFields(input.name, (accepted.get(input.name) ?? input.default) as InputRecord, fields, arrays);
  }
  for (const def of program.definitions) results.set(def.name, evaluateDefinition(program, def.name, results, values, budget, arrays, fields));
  return results;
}

/** @internal A lookup of results that also reads array inputs' current values (#86). */
export function withArrays(results: ReadonlyMap<string, ScalarResult>, arrays: ReadonlyMap<string, InputArray>): Lookup {
  if (!arrays.size) return n => results.get(n);
  return n => {
    const r = results.get(n);
    if (r) return r;
    const items = arrays.get(n);
    return items ? { kind: 'array', items } : undefined;
  };
}

/** @internal Evaluate one definition given the results so far. */
export function evaluateDefinition(program: Program, name: string, results: ReadonlyMap<string, ScalarResult>, values: ReadonlyMap<string, InputValue>, budget: Budget, arrays: ReadonlyMap<string, InputArray> = new Map(), fields?: ReadonlyMap<string, number | string>): ScalarResult {
  const index = program.names.get(name)?.index ?? -1;
  const def = index >= 0 ? program.definitions[index] : undefined;
  if (!def) return results.get(name) ?? { kind: 'error', message: `unknown name "${name}"` };
  if (def.kind === 'input') {
    if (def.text) {
      const v = def.record ? fields?.get(name) : values.get(name);
      return { kind: 'string', value: typeof v === 'string' && (def.record || !checkInputValue(program, name, v)) ? v : def.default };
    }
    if (def.record) return { kind: 'value', value: (fields?.get(name) as number | undefined) ?? def.default };
    const v = values.get(name);
    return { kind: 'value', value: typeof v === 'number' && checkInputValue(program, name, v) === undefined ? v : def.default };
  }
  return evaluateDisplay(def.expr, withArrays(results, arrays), budget);
}

/* Generated rows (#365): from / next / until, evaluated as one chain within one budget. */

/** A row generator's prepared expressions. `missing`: how many of the first cells may give a missing number (#547); in any other cell it is an error. `cells` are scalar expressions read for each shown row, or the error of one that didn't compile. */
export type RowsProgram = { name: string; displayColumns?: number; missing?: number; from?: Expr; until?: Expr; cells: readonly (Expr | Extract<Result, { kind: 'error' }>)[] }
  & ({ next: Expr; rows?: undefined } | { rows: Expr; next?: undefined });

/**
 * Why generation stopped: `until` held for the last row, the row cap was reached, `rows` ran out
 * (#517), or `from`, `next`, `rows` or `until` failed at row `row` (0-based).
 */
export type RowsEnd =
  | { kind: 'until' }
  | { kind: 'max' }
  | { kind: 'done' }
  | { kind: 'error'; part: 'from' | 'next' | 'rows' | 'until'; row: number; message: string; span?: Span };

/** `count`: rows generated; `shown`: the indexes of the rows shown, each with one result per cell in `cells`. */
export type RowsResult<T extends ScalarResult = Result> = { count: number; shown: number[]; cells: T[][]; end: RowsEnd };

/** The rows shown with `every`: rows 0, every, 2·every, …, and always the last one. */
export function pickRows(count: number, every = 1): number[] {
  const step = Number.isInteger(every) && every >= 1 ? every : 1;
  const out: number[] = [];
  for (let i = 0; i < count; i += step) out.push(i);
  if (count > 0 && out[out.length - 1] !== count - 1) out.push(count - 1);
  return out;
}

/**
 * Finish a row: read every field once, so the next row reads finished values and the chain never
 * nests deeper than one row. A field that fails keeps its error (a cell or the stop condition that
 * reads it shows it); the row itself still exists.
 */
function complete(v: Value, lookup: Lookup, budget: Budget, done = new Set<object>()): void {
  // Scalars and arrays are already finished.
  if (typeof v !== 'object' || isArray(v)) return;
  // A record can be shared by many fields (a function may build {x: a, y: a} many levels deep): finish
  // each record once, and charge every field read, so the work is bounded by the step budget (#378 review).
  if (done.has(v)) return;
  done.add(v);
  budget.enter();
  try {
    for (const name of v.names()) {
      const cell = v.cell(name);
      if (!cell) continue;
      budget.step();
      try { complete(force(cell, lookup, budget), lookup, budget, done); }
      catch (e) {
        if (!(e instanceof EvalError)) throw e;
        cell.failed ??= e;
      }
    }
  } finally { budget.leave(); }
}

/** Whether a row is a number, missing or not (#547), rather than a record. */
const scalarRow = (v: Value): boolean => typeof v === 'number' || v === NONE;

/**
 * Generate rows: `from` is row 0; while `until` is false (or absent) and fewer than `max` rows
 * exist, `next` (with the name bound to the current row) gives the next row. The row for which
 * `until` holds is the last one. With `rows` (#517) instead of `next`, the rows are `from` (when
 * given) and then the elements of that array, in order, under the same `until` and `max`; when
 * they run out first, generation ends there (`done`). Then each shown row's cells are evaluated
 * with the name bound to it. Every step, of every row and cell, is charged to `budget`. Never
 * throws for calc errors.
 */
export function evaluateRows(p: RowsProgram, lookup: Lookup, max: number, every = 1, budget = new Budget(DEFAULT_LIMITS.maxSteps)): RowsResult<ScalarResult> {
  const rows: Value[] = [];
  const placeholder: Expr = { kind: 'num', value: 0, span: (p.from ?? p.rows ?? p.next)!.span };
  const frameOf = (row: Value): Frame => ({ defs: new Map([[p.name, placeholder]]), values: new Map([[p.name, row]]) });
  const depth = budget.nesting();
  const failure = (part: 'from' | 'next' | 'rows' | 'until', row: number, e: unknown): RowsEnd => {
    const { result } = calcError(e, budget, depth);
    return { kind: 'error', part, row, message: result.message, ...(result.span ? { span: result.span } : {}) };
  };
  const limit = Math.max(0, Math.floor(max));
  let end: RowsEnd = { kind: 'max' };
  let current: Value | undefined;
  if (p.from) {
    try {
      current = evalExpr(p.from, lookup, budget);
      complete(current, lookup, budget);
    } catch (e) { end = failure('from', 0, e); current = undefined; }
  }
  // rows= (#517): the array is computed once, in full; only its display is cut.
  let source: readonly Value[] | undefined;
  if (p.rows && end.kind !== 'error') {
    try {
      const array = evalExpr(p.rows, lookup, budget);
      if (!isArray(array)) throw new EvalError({ kind: 'error', message: 'rows must give an array', span: p.rows.span });
      source = array.items;
    } catch (e) {
      // As with next=, the rows stop where they fail: from (when given, and shown by limit) is still row 0.
      end = failure('rows', current === undefined ? 0 : 1, e);
      if (current !== undefined && limit > 0) {
        rows.push(current);
        // from was the last row anyway when until holds for it, or when the limit is 1.
        if (limit === 1) end = { kind: 'max' };
        if (p.until) {
          try { if (num(evalExpr(p.until, lookup, budget, frameOf(current)), p.until) !== 0) end = { kind: 'until' }; }
          catch (e) { end = failure('until', 0, e); }
        }
      }
    }
  }
  if (source) {
    const prefix = current === undefined ? 0 : 1;
    const isRecord = current !== undefined ? !scalarRow(current) : source.length > 0 && !scalarRow(source[0]!);
    for (let i = 0; i < limit; i++) {
      if (i >= prefix) {
        if (i - prefix >= source.length) { end = { kind: 'done' }; break; }
        current = source[i - prefix]!;
        try {
          // The type checker makes every element the same type as from; this is defence in depth.
          if (!scalarRow(current) !== isRecord) throw new EvalError({ kind: 'error', message: isRecord ? 'every element of rows must be a record, like from' : 'every element of rows must be a number, like from', span: p.rows!.span });
          complete(current, lookup, budget);
        } catch (e) { end = failure('rows', i, e); break; }
      }
      rows.push(current!);
      if (p.until) {
        try {
          if (num(evalExpr(p.until, lookup, budget, frameOf(current!)), p.until) !== 0) { end = { kind: 'until' }; break; }
        } catch (e) { end = failure('until', i, e); break; }
      }
    }
  } else if (p.next) {
    const isRecord = current !== undefined && !scalarRow(current);
    for (let i = 0; current !== undefined && i < limit; i++) {
      rows.push(current);
      const frame = frameOf(current);
      if (p.until) {
        try {
          if (num(evalExpr(p.until, lookup, budget, frame), p.until) !== 0) { end = { kind: 'until' }; break; }
        } catch (e) { end = failure('until', i, e); break; }
      }
      if (i === max - 1) break;
      try {
        const next = evalExpr(p.next, lookup, budget, frame);
        // The type checker makes next the same type as from; this is defence in depth.
        if (!scalarRow(next) !== isRecord) throw new EvalError({ kind: 'error', message: isRecord ? 'next must give a record, like from' : 'next must give a number, like from', span: p.next.span });
        complete(next, lookup, budget);
        current = next;
      } catch (e) { end = failure('next', i, e); break; }
    }
  }
  const shown = pickRows(rows.length, every);
  let bytes = 0;
  const cells = shown.map(index => {
    const frame = frameOf(rows[index]!);
    return p.cells.map((cell, i): ScalarResult => {
      if (cell.kind === 'error') return cell;
      try {
        const value = evalExpr(cell, lookup, budget, frame);
        if (typeof value === 'string' && i < (p.displayColumns ?? 0)) {
          bytes += accountText(value, cell, budget, bytes);
          return { kind: 'string', value };
        }
        if (value === NONE && i < (p.missing ?? 0)) return { kind: 'none' };
        return { kind: 'value', value: num(value, cell) };
      }
      catch (e) { return calcError(e, budget, depth).result; }
    });
  });
  return { count: rows.length, shown, cells, end };
}
