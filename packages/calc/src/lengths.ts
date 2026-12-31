import type { InputConstraint } from './input-constraints.js';
import { constant, MAX_ARRAY_LENGTH } from './builtins.js';
import { isStackOverflow } from './evaluate.js';
import { authored as authoredName } from './missing.js';
import { MAX_ARRAY_INPUT_LENGTH, type Diagnostic, type Expr, type Shape, type Program, type Range, type Span, type UserFunction } from './types.js';

/**
 * The lengths an array can have (CALC-NESTED "Lengths"): the smallest and the largest, over every
 * input value in the declared ranges. `element` is the same for the elements of an array of arrays
 * (the union over its elements), when it is known.
 */
export type LengthRange = { readonly min: number; readonly max: number; readonly element?: LengthRange };

/**
 * The analysis is an abstract evaluation of calc expressions (CALC-NESTED "Lengths"): each
 * expression gets an abstract value, which for a number is an interval and for an array a length
 * interval and the abstract value of its elements (their union). Records hold their fields, which
 * stay lazy as in evaluation. It follows literals, `range`, `for`, `scan`, `if`, blocks, names,
 * record fields, array elements, function calls (the body, with the arguments' values; there is
 * no recursion in calc, and a guard stops it anyway) and array inputs (from 0 to
 * MAX_ARRAY_INPUT_LENGTH members). Anything it can't follow is unknown.
 *
 * Besides the intervals, each value carries what the index checks need to avoid false warnings:
 * `exact` (both ends are reached for some inputs), `deps` (the inputs it depends on, so a length
 * and an index that depend on the same input are never compared as if independent), `int` (a whole
 * number) and `safe` (evaluating it can't fail, so `len(xs)` of a known length can fold).
 */
type Deps = ReadonlySet<string>;
type Num = { k: 'num'; lo: number; hi: number; int: boolean; exact: boolean; deps: Deps; safe: boolean };
type Len = { min: number; max: number; exact: boolean; deps: Deps; loose?: boolean };
type Arr = { k: 'arr'; len?: Len; elem?: AV; safe: boolean };
/** `picked`: read by an index, so its fields are PICKED. */
type Rec = { k: 'rec'; safe: boolean; fields: ReadonlyMap<string, Lazy>; picked?: boolean };
// Text contributes to array cardinality but never supplies a numeric interval.
type Str = { k: 'str'; safe: boolean };
type AV = Num | Arr | Rec | Str;
type Lazy = { force(guards: Deps): AV | undefined };

/** What the analysis knows about document names. */
export type World = {
  /** A numeric input, with its declared range. */
  input(name: string): { range?: Range; text?: true } | undefined;
  /** A scalar value name: its (simplified) expression, or its proven constant. */
  value(name: string): Expr | number | string | undefined;
  /** A document array's expression; array inputs are `arrayInput`. */
  array(name: string): Expr | undefined;
  /** An array input (#86), with the range of its members. */
  arrayInput(name: string): { range?: Range; constraint?: InputConstraint } | undefined;
};

/**
 * The locals, parameters and narrowed names in scope, innermost first. A block's names share one map, and each
 * local sees only the ones before it (`seen`), so a block of many locals copies nothing.
 */
class Env {
  constructor(private readonly own: ReadonlyMap<string, { at: number; value: Lazy }>, private readonly seen = Infinity, private readonly outer?: Env) {}
  static of(names: readonly (readonly [string, Lazy])[], outer?: Env): Env {
    copied += 4 * ENTRY * names.length;
    const own = new Map<string, { at: number; value: Lazy }>();
    for (const [name, value] of names) own.set(name, { at: 0, value });
    return new Env(own, Infinity, outer);
  }
  get(name: string): Lazy | undefined {
    for (let env: Env | undefined = this; env; env = env.outer) {
      copied++;
      const found = env.own.get(name);
      if (found && found.at < env.seen) return found.value;
    }
    return undefined;
  }
}

type Site = { span: Span; fn: string };
type Cx = {
  env: Env;
  /** Inputs and names read by the conditions this expression is under: an index they touch is guarded. */
  guards: Deps;
  depth: number;
  /** In a function call: the outermost call in document code (where problems are reported) and the function. */
  site?: Site;
  fns: ReadonlySet<string>;
  owner?: string;
};

const EMPTY: Deps = new Set();
/** In `guards`: the expression runs only sometimes (under a condition, or once for each element), whatever decides it. */
const SOMETIMES = '?';
/** In `guards`: the expression may never run at all, for any input. A problem in it is a warning, never an error (#663). */
const MAYBE_NEVER = '?!';
/**
 * In `deps`: from an element read by an index. Its interval covers every element, and which one it is isn't
 * followed, so `[0, 12][k]` may never be 0 here. Two such values are not related by it (`disjoint`).
 */
const PICKED = '[]';
const MAX_DEPTH = 64;
/** Document names analysed one inside another (each in document scope) before the chain is cut. */
const MAX_DOC_DEPTH = 100;
/**
 * `depth` in a context starts again where a lazy value (a record field, a block local, an argument)
 * or a document name is analysed, so a chain of those, each read by the next, nested without a
 * bound: the fields of 630 record arrays, each made from the one before, overflowed the JS stack.
 *
 * A lazy value or a document name first read LAZY_LIVE expressions deeper than its home is analysed
 * from that home instead (see `retry`), so a chain of them costs no depth, whatever its length.
 * Documents stay below that: the examples reach 14 expressions, one inside another.
 */
const LAZY_LIVE = 64;
/**
 * Expressions analysed one inside another, however they are reached, before the innermost is
 * unknown. What still nests without a home to return to: lazy values made by an analysis still in
 * progress (the arguments of calls nested in one another), and anything at all once an analysis has
 * spent its budget again on values put off. The JS stack holds more than twice as many.
 */
const MAX_LIVE = 400;
/** Unions of record fields read one inside another (a chain of `if`s between records) before the innermost is unknown. */
const MAX_UNIONS = 4000;
/**
 * Where a value read too deep is analysed instead: the entry point, for document names and the lazy
 * values of names already analysed, or the block that made it, while that block's result is being
 * analysed (`active`). `live`: the expressions in progress there.
 */
type Home = { live: number; active: boolean };
/** Thrown to its home by a value that is read too deep to be analysed where it is read: `force` analyses it. */
class Deferred { constructor(readonly home: Home, readonly force: () => void) {} }
/**
 * The analysis of one remembered value, a document name's or a lazy value's. Once it is `settled`,
 * the lazy values made in it are part of what is remembered, and can be analysed from its `home`.
 */
type Scope = { settled: boolean; home(): Home | undefined };
/** Arithmetic past this could overflow to a non-finite number, an evaluation error. */
const SAFE_MAGNITUDE = 1e300;

/**
 * Work since the last visit was counted, in entries copied: a step that merges large sets, copies a long list of
 * locals or reads a long condition for its names costs more than one visit (#662).
 */
let copied = 0;
const COPIES_PER_VISIT = 64;
/** A `Map` entry or an expression node costs a few copied names. */
const ENTRY = 3;
const copyOf = <T>(map: ReadonlyMap<string, T>): Map<string, T> => { copied += ENTRY * map.size; return new Map(map); };
const union = (a: Deps, b: Deps): Deps => {
  if (!a.size || a === b) return b;
  if (!b.size) return a;
  copied += a.size + b.size;
  return new Set([...a, ...b]);
};
/** How many dependencies are followed: all but PICKED, as in `disjoint`. */
const followed = (deps: Deps): number => deps.size - Number(deps.has(PICKED));
const disjoint = (a: Deps, b: Deps): boolean => { for (const x of a) if (x !== PICKED && b.has(x)) return false; return true; };
const num = (lo: number, hi: number, o: Partial<Num> = {}): Num => ({ k: 'num', lo, hi, int: false, exact: false, deps: EMPTY, safe: false, ...o });
const point = (v: number): Num => num(v, v, { int: Number.isInteger(v), exact: true, safe: Number.isFinite(v) });
const isPoint = (v: AV | undefined): v is Num => v?.k === 'num' && v.lo === v.hi && Number.isFinite(v.lo);
const known = (v: AV | undefined): Lazy => ({ force: () => v });
/** A declaration bounds every future edit. The default alone never proves a length.
 * Leave reachability conservative because shared document budgets can narrow a domain. */
function constrainedInput(c: InputConstraint, deps: Deps): AV {
  if (c.kind === 'string') return { k: 'str', safe: true };
  if (c.kind === 'number') return num(c.range?.min ?? -Infinity, c.range?.max ?? Infinity, { deps, safe: true });
  if (c.kind === 'record') {
    const fields = new Map<string, Lazy>();
    for (const [name, field] of c.fields) fields.set(name, known(constrainedInput(field, deps)));
    return { k: 'rec', fields, safe: true };
  }
  const { min, max } = c.size;
  const loose = min === 0 && max === MAX_ARRAY_INPUT_LENGTH;
  return { k: 'arr', safe: true, elem: constrainedInput(c.element, deps),
    len: { min, max, deps, exact: min === max, loose } };
}

/** The guards of a body that runs once for each element, or for each call. */
const eachOf = (len: Len | undefined): Deps => new Set(len && len.min > 0 ? [SOMETIMES] : [SOMETIMES, MAYBE_NEVER]);
/** `v` as read by an index (`PICKED`). One whole number is what it is, whichever element it comes from. */
const picked = (v: AV): AV => {
  if (v.k === 'num' && v.lo !== v.hi) return { ...v, deps: union(v.deps, new Set([PICKED])) };
  if (v.k === 'arr' && v.len) return { ...v, len: { ...v.len, deps: union(v.len.deps, new Set([PICKED])) } };
  return v.k === 'rec' ? { ...v, picked: true } : v;
};
/** A value that has been computed: reading it again can't fail (an element of a made array, a `for` name). */
const made = (v: AV | undefined): AV | undefined => {
  if (v?.k === 'num' || v?.k === 'str') return { ...v, safe: true };
  if (v?.k !== 'arr') return v;
  const elem = made(v.elem);
  return { k: 'arr', ...(v.len ? { len: v.len } : {}), ...(elem ? { elem } : {}), safe: true };
};
const lenText = (l: Len): string => l.min === l.max
  ? l.max === 0 ? 'no elements' : `${l.max} element${l.max === 1 ? '' : 's'} (indexes 0 to ${l.max - 1})`
  : `${l.min} to ${l.max} elements`;
const rangeText = (lo: number, hi: number): string => (lo === hi ? `${lo}` : `${lo} to ${hi}`);

/** Unions of record fields being read, one inside another. */
let unions = 0;
function fieldUnion(x: Lazy, y: Lazy): Lazy {
  return {
    force: guards => {
      if (unions >= MAX_UNIONS) return undefined;
      copied += 4 * ENTRY;
      unions++;
      try { return hull(x.force(guards), y.force(guards), false); } finally { unions--; }
    },
  };
}

/** The union of two values; `exact` only when the caller knows both ends are reached. */
function hull(a: AV | undefined, b: AV | undefined, exact: boolean, deps: Deps = EMPTY): AV | undefined {
  if (!a || !b) return undefined;
  if (a.k === 'num' && b.k === 'num') {
    const same = a.lo === b.lo && a.hi === b.hi && a.lo === a.hi;
    return num(Math.min(a.lo, b.lo), Math.max(a.hi, b.hi), {
      int: a.int && b.int, exact: same ? a.exact && b.exact && !followed(deps) : exact && a.exact && b.exact,
      deps: union(union(a.deps, b.deps), deps), safe: a.safe && b.safe,
    });
  }
  if (a.k === 'str' && b.k === 'str') return { k: 'str', safe: a.safe && b.safe };
  if (a.k === 'arr' && b.k === 'arr') {
    const len = a.len && b.len ? {
      min: Math.min(a.len.min, b.len.min), max: Math.max(a.len.max, b.len.max), exact: exact && a.len.exact && b.len.exact,
      deps: union(union(a.len.deps, b.len.deps), deps), ...(a.len.loose || b.len.loose ? { loose: true } : {}),
    } : undefined;
    const elem = !a.len || a.len.max ? !b.len || b.len.max ? hull(a.elem, b.elem, false) : a.elem : b.elem;
    return { k: 'arr', ...(len ? { len } : {}), ...(elem ? { elem } : {}), safe: a.safe && b.safe };
  }
  if (a.k === 'rec' && b.k === 'rec') {
    if (a.fields.size !== b.fields.size) return undefined;
    copied += 2 * ENTRY * a.fields.size;
    const fields = new Map<string, Lazy>();
    for (const [name, x] of a.fields) {
      const y = b.fields.get(name);
      if (!y) return undefined;
      fields.set(name, fieldUnion(x, y));
    }
    return { k: 'rec', fields, safe: a.safe && b.safe, ...(a.picked || b.picked ? { picked: true } : {}) };
  }
  return undefined;
}

/** Names an expression reads (an over-approximation: locals are not told apart). */
function namesIn(e: Expr, out: Set<string> = new Set(), depth = 0): Set<string> {
  if (depth > MAX_DEPTH) return out;
  copied += ENTRY;
  if (e.kind === 'ref' || e.kind === 'arrayRef') out.add(e.name);
  else if (e.kind === 'call' && e.fn === 'len') out.add('len()');
  const kids: Expr[] = e.kind === 'bin' || e.kind === 'coalesce' ? [e.left, e.right] : e.kind === 'not' || e.kind === 'neg' ? [e.arg] : e.kind === 'call' || e.kind === 'if' ? e.args
    : e.kind === 'block' ? [...e.defs.map(d => d.expr), e.result] : e.kind === 'record' ? e.fields.map(f => f.expr) : e.kind === 'field' ? [e.of]
    : e.kind === 'index' ? [e.of, e.index] : e.kind === 'with' ? [e.base, e.rec] : e.kind === 'array' ? e.items
    : e.kind === 'for' ? [e.source, ...(e.filter ? [e.filter] : []), e.body] : e.kind === 'loop' ? [e.init, e.over, e.body] : [];
  for (const k of kids) namesIn(k, out, depth + 1);
  return out;
}

/** A name as its author wrote it, without the prefix a module adds inside (#664). */
const authored = (name: string): string => authoredName(name) ?? '…';
const PRECEDENCE: Record<string, number> = { '+': 1, '-': 1, '*': 2, '/': 2 };
/** A short text for an expression in a message: names, numbers and simple arithmetic; otherwise "…". */
function show(e: Expr, depth = 0): string {
  if (depth > 3) return '…';
  /** An operand, in parentheses when it is an operation that binds less than `least`. */
  const part = (x: Expr, least: number): string => (x.kind === 'bin' && (PRECEDENCE[x.op] ?? least) < least ? `(${show(x, depth + 1)})` : show(x, depth + 1));
  switch (e.kind) {
    case 'num': return `${e.value}`;
    case 'ref': case 'arrayRef': return e.name.startsWith('#') ? '…' : authored(e.name);
    case 'neg': return `-${e.arg.kind === 'neg' ? `(${show(e.arg, depth + 1)})` : part(e.arg, 2)}`;
    case 'field': return `${show(e.of, depth + 1)}.${e.name}`;
    case 'index': return `${show(e.of, depth + 1)}[${show(e.index, depth + 1)}]`;
    case 'bin': return PRECEDENCE[e.op] ? `${part(e.left, PRECEDENCE[e.op]!)} ${e.op} ${part(e.right, PRECEDENCE[e.op]! + 1)}` : '…';
    case 'call': return `${authored(e.fn)}(${e.args.length === 1 ? show(e.args[0]!, depth + 1) : '…'})`;
    default: return '…';
  }
}
const arrayName = (e: Expr): string => { const s = show(e); return s.includes('…') ? 'the array' : s; };

/** The branch a `len(xs) op k` test sets: the length interval it allows when true. */
function lengthTest(op: string, k: number): { min: number; max: number } | undefined {
  switch (op) {
    case '>': return { min: Math.floor(k) + 1, max: Infinity };
    case '>=': return { min: Math.ceil(k), max: Infinity };
    case '<': return { min: 0, max: Math.ceil(k) - 1 };
    case '<=': return { min: 0, max: Math.floor(k) };
    case '==': return Number.isInteger(k) ? { min: k, max: k } : { min: 1, max: 0 };
    default: return undefined;
  }
}
const NEGATE: Record<string, string> = { '>': '<=', '>=': '<', '<': '>=', '<=': '>', '==': '!=', '!=': '==' };
const FLIP: Record<string, string> = { '>': '<', '>=': '<=', '<': '>', '<=': '>=', '==': '==', '!=': '!=' };

export type AnalysisOptions = {
  /** Abstract evaluation steps for the whole analysis; past it, everything is unknown. */
  budget?: number;
  /** Collect the checks (CALC-NESTED "Checks"): of indexes, or also of `mean`, `min` and `max` of an empty array (#547). */
  check?: 'indexes' | 'all';
  /** Names that are block locals or parameters where the analysed expression is (unknown values). */
  opaque?: Iterable<string>;
};

export class LengthAnalysis {
  readonly diagnostics: Diagnostic[] = [];
  private visits = 0;
  /** Of `visits`, those of document names analysed to the end: an abandoned analysis keeps them (see `retry`). */
  private kept = 0;
  /** Visits of abandoned analyses, made again. Past the budget nothing more is put off, so all the work is bounded. */
  private wasted = 0;
  private docDepth = 0;
  /** Calls of `av` in progress. */
  private live = 0;
  /** The entry point, active while one is running. */
  private readonly entry: Home = { live: 0, active: false };
  /** The remembered value being analysed, innermost. */
  private scope: Scope = { settled: false, home: () => undefined };
  private readonly budget: number;
  private readonly check: AnalysisOptions['check'];
  private readonly memo = new Map<string, AV | undefined | null>();
  private readonly reported = new Map<string, Diagnostic>();
  /** Positions with a problem found without call context: the same problem in a call is not repeated. */
  private readonly plain = new Map<string, Diagnostic>();
  private readonly root: Cx;

  constructor(private readonly world: World, options: AnalysisOptions = {}) {
    this.budget = options.budget ?? 10_000;
    this.check = options.check;
    this.root = { env: Env.of([...(options.opaque ?? [])].map(name => [name, known(undefined)])), guards: EMPTY, depth: 0, fns: new Set() };
  }

  /** The length of an expression in document scope, and whether it comes from an array input (whose members calc doesn't see). */
  lengthAndSource(e: Expr): { range: LengthRange; loose: boolean } | undefined {
    const v = this.settle(() => this.av(e, this.root));
    const range = toRange(v);
    return range && v?.k === 'arr' ? { range, loose: !!v.len?.loose } : undefined;
  }
  /** The length of a document array name. */
  lengthOfName(name: string): LengthRange | undefined { return toRange(this.doc(name)); }
  /** A document name: a value or an array, analysed once in document scope. */
  doc(name: string): AV | undefined { return this.settle(() => this.read(name)); }
  /** Whether `e` (in document scope) is an array of one known length whose evaluation can't fail: then `len(e)` is that number. */
  constantLength(e: Expr): number | undefined {
    const v = this.settle(() => this.av(e, this.root));
    return v?.k === 'arr' && v.safe && v.len && v.len.min === v.len.max && !v.len.loose ? v.len.min : undefined;
  }
  /** Analyse a function body on its own, its parameters unknown (for the checks that don't depend on them). */
  analyseFunction(fn: UserFunction): void {
    const env = Env.of(fn.binders.map(p => [p, known(undefined)]), this.root.env);
    this.settle(() => this.av(fn.body, { ...this.root, env, guards: eachOf(undefined), fns: new Set([fn.name]), owner: fn.name }));
  }

  /** Runs an analysis from an entry point, the home of the lazy values of names already analysed. */
  private settle<T>(run: () => T): T {
    if (this.entry.active) return run();
    this.entry.active = true;
    copied = 0;
    try { return this.retry(this.entry, run); } finally { this.entry.active = false; }
  }

  /**
   * Runs an analysis at the home of document names and lazy values. When it reads one of them too
   * deep (LAZY_LIVE), it is abandoned: the value is analysed from here, on a shallow stack, and the
   * analysis starts again, now finding the value. That value may put off another in the same way,
   * so a chain of them is analysed from its far end in this loop, each link once more than otherwise.
   * A lazy value comes here only while what holds it outlasts the attempt (`Scope`): one made by
   * the abandoned analysis itself would be made anew by the next. What an abandoned analysis
   * reported is not reported twice, and the names it finished stay remembered. Its other visits are
   * made again, so they count once against the budget, as if nothing had been put off.
   */
  private retry<T>(home: Home, run: () => T): T {
    const deferred: (() => void)[] = [];
    for (;;) {
      const visits = this.visits, kept = this.kept;
      try {
        if (!deferred.length) return run();
        deferred[deferred.length - 1]!();
        deferred.pop();
      } catch (e) {
        if (!(e instanceof Deferred) || e.home !== home) throw e;
        const keep = this.kept - kept;
        this.wasted += this.visits - visits - keep;
        this.visits = visits + keep;
        deferred.push(e.force);
      }
    }
  }
  /** Whether a value read here is analysed from `home` instead. */
  private defers(home: Home | undefined): home is Home {
    return !!home?.active && this.live >= home.live + LAZY_LIVE && this.wasted <= this.budget;
  }
  /** Analyses a document name in a scope of its own; `run` remembers the result. */
  private named(run: () => AV | undefined): AV | undefined {
    const outer = this.scope, scope: Scope = this.scope = { settled: false, home: () => this.entry };
    const visits = this.visits, kept = this.kept;
    try {
      const v = run();
      scope.settled = true;
      this.kept = kept + this.visits - visits;
      return v;
    } finally { this.scope = outer; }
  }

  /** A document name read by an expression, or asked for. */
  private read(name: string): AV | undefined {
    const m = this.memo.get(name);
    if (m !== undefined) return m ?? undefined;
    // A long chain of names not analysed yet nests one analysis in another: past a bound, unknown (not remembered).
    if (this.docDepth >= MAX_DOC_DEPTH) return undefined;
    if (this.defers(this.entry)) {
      // Analysed from the entry point as deep in the chain of names as it is here, so the chain is cut where it would be.
      const depth = this.docDepth;
      throw new Deferred(this.entry, () => {
        const outer = this.docDepth;
        this.docDepth = depth;
        try { this.read(name); } finally { this.docDepth = outer; }
      });
    }
    this.docDepth++;
    let done = false;
    try {
      const v = this.named(() => this.docOnce(name));
      done = true;
      return v;
    } finally {
      this.docDepth--;
      // An abandoned analysis is not a result.
      if (!done) this.memo.delete(name);
    }
  }
  /** A document array of the simplifier's world, which has none: its expression is in the reference. */
  private cell(e: Extract<Expr, { kind: 'arrayRef' }>): AV | undefined {
    const m = this.memo.get(e.name);
    if (m !== undefined) return m ?? undefined;
    if (this.defers(this.entry)) throw new Deferred(this.entry, () => { this.cell(e); });
    return this.named(() => {
      const v = this.av(e.cell.expr!, { ...this.root, owner: e.name });
      this.memo.set(e.name, v ?? null);
      return v;
    });
  }
  private docOnce(name: string): AV | undefined {
    this.memo.set(name, null);
    let v: AV | undefined;
    const input = this.world.input(name);
    const arrayInput = input ? undefined : this.world.arrayInput(name);
    if (input?.text) v = { k: 'str', safe: true };
    else if (input) {
      const r = input.range && Number.isFinite(input.range.min) && Number.isFinite(input.range.max) ? input.range : undefined;
      v = num(r ? r.min : -Infinity, r ? r.max : Infinity, { exact: !!r, deps: new Set([name]), safe: true });
    } else if (arrayInput) {
      const r = arrayInput.range;
      const deps = new Set([name]);
      v = arrayInput.constraint ? constrainedInput(arrayInput.constraint, deps)
        : { k: 'arr', len: { min: 0, max: MAX_ARRAY_INPUT_LENGTH, exact: false, deps, loose: true }, elem: num(r ? r.min : -Infinity, r ? r.max : Infinity, { deps, safe: true }), safe: true };
    } else {
      const value = this.world.value(name);
      const array = value === undefined ? this.world.array(name) : undefined;
      const c = value === undefined && array === undefined ? constant(name) : undefined;
      v = typeof value === 'number' ? point(value) : typeof value === 'string' ? { k: 'str', safe: true }
        : value ? this.av(value, { ...this.root, owner: name })
        : array ? this.av(array, { ...this.root, owner: name }) : c !== undefined ? point(c) : undefined;
    }
    // An unfinished analysis (out of budget) is not remembered as a result.
    if (v === undefined && this.visits > this.budget) this.memo.delete(name);
    else this.memo.set(name, v ?? null);
    return v;
  }

  av(e: Expr, cx: Cx): AV | undefined {
    if (copied >= COPIES_PER_VISIT) { this.visits += Math.floor(copied / COPIES_PER_VISIT); copied %= COPIES_PER_VISIT; }
    if (cx.depth > MAX_DEPTH || ++this.visits > this.budget || this.live >= MAX_LIVE) return undefined;
    this.live++;
    try { return this.analyse(e, cx); } finally { this.live--; }
  }

  private analyse(e: Expr, cx: Cx): AV | undefined {
    const deeper = { ...cx, depth: cx.depth + 1 };
    switch (e.kind) {
      case 'num': return point(e.value);
      case 'str': return { k: 'str', safe: true };
      case 'skip': return undefined;
      // A missing number (#547) is unknown, and so is all that can be missing: an interval is always of a
      // number that is there, so no length, index or constant is ever proven from a value that may be missing.
      case 'none': return undefined;
      case 'coalesce': {
        const left = this.av(e.left, deeper);
        // The right side runs only when the left is missing: what they both read guards its indexes.
        this.av(e.right, { ...deeper, guards: union(union(cx.guards, this.tokens(e.left, left)), eachOf(undefined)) });
        return left?.k === 'num' ? left : undefined;
      }
      case 'ref': {
        const local = cx.env.get(e.name);
        if (local) return local.force(cx.guards);
        const narrowed = cx.env.get('@' + e.name);
        if (narrowed) return narrowed.force(cx.guards);
        return this.read(e.name);
      }
      case 'arrayRef': {
        const narrowed = cx.env.get('@' + e.name);
        if (narrowed) return narrowed.force(cx.guards);
        if (this.world.array(e.name)) return this.read(e.name);
        if (!e.cell.expr) return undefined;
        if (e.cell.expr.kind === 'ref' && e.cell.expr.name === e.name) return this.read(e.name);
        return this.cell(e);
      }
      case 'neg': {
        const a = this.av(e.arg, deeper);
        if (a?.k !== 'num') return undefined;
        return num(-a.hi, -a.lo, { int: a.int, exact: a.exact, deps: a.deps, safe: a.safe });
      }
      case 'not': {
        const a = this.av(e.arg, deeper);
        if (a?.k !== 'num') return undefined;
        if (a.lo > 0 || a.hi < 0) return { ...point(0), safe: a.safe, deps: a.deps };
        if (a.lo === 0 && a.hi === 0) return { ...point(1), safe: a.safe, deps: a.deps };
        return num(0, 1, { int: true, exact: a.exact && (a.lo === 0 || a.hi === 0), deps: a.deps, safe: a.safe });
      }
      case 'bin': return this.binary(e, deeper);
      case 'call': return this.call(e, deeper);
      case 'if': return this.conditional(e, deeper);
      case 'block': {
        const own = new Map<string, { at: number; value: Lazy }>();
        // The locals last as long as this analysis of the block: a chain of them is analysed from here.
        const block: Home = { live: this.live, active: true };
        copied += 4 * ENTRY * e.defs.length;
        for (const d of e.defs) own.set(d.name, { at: own.size, value: this.lazy(d.expr, { ...deeper, env: new Env(own, own.size, cx.env) }, block) });
        const env = new Env(own, Infinity, cx.env);
        try { return this.retry(block, () => this.av(e.result, { ...deeper, env })); }
        finally { block.active = false; }
      }
      case 'record': {
        const fields = new Map<string, Lazy>();
        copied += 4 * ENTRY * e.fields.length;
        for (const f of e.fields) fields.set(f.name, this.lazy(f.expr, deeper));
        return { k: 'rec', fields, safe: true };
      }
      case 'field': {
        const of = this.av(e.of, deeper);
        if (of?.k !== 'rec') return undefined;
        const value = of.fields.get(e.name)?.force(cx.guards);
        return value && { ...(of.picked ? picked(value) : value), safe: of.safe && value.safe };
      }
      case 'with': {
        const base = this.av(e.base, deeper), rec = this.av(e.rec, deeper);
        if (rec?.k !== 'rec') return undefined;
        const fields = copyOf(base?.k === 'rec' ? base.fields : new Map<string, Lazy>());
        for (const [n, f] of rec.fields) fields.set(n, f);
        return { k: 'rec', fields, safe: base?.k === 'rec' && base.safe && rec.safe, ...(rec.picked || (base?.k === 'rec' && base.picked) ? { picked: true } : {}) };
      }
      case 'array': {
        const items = e.items.map(item => this.av(item, deeper));
        let elem: AV | undefined = items[0];
        for (let i = 1; i < items.length && elem; i++) elem = hull(elem, items[i], true);
        const n = e.items.length;
        return { k: 'arr', len: { min: n, max: n, exact: true, deps: EMPTY }, ...(elem ? { elem } : {}), safe: items.every(v => v?.safe) };
      }
      case 'for': return this.loopFor(e, deeper);
      case 'loop': {
        const over = this.av(e.over, deeper);
        const init = this.av(e.init, deeper);
        if (over?.k !== 'arr' || !over.len || over.len.max > 0) {
          // The state is known only at the start; in the body it is a record with unknown fields, or unknown.
          const state = init?.k === 'rec' ? { k: 'rec' as const, safe: true, fields: new Map([...init.fields.keys()].map(n => [n, known(undefined)] as [string, Lazy])) } : undefined;
          const env = Env.of([[e.state, known(state)], [e.name, known(made(over?.k === 'arr' ? over.elem : undefined))]], cx.env);
          this.av(e.body, { ...deeper, env, guards: union(cx.guards, eachOf(over?.k === 'arr' ? over.len : undefined)) });
        }
        if (e.mode === 'fold' || over?.k !== 'arr') return undefined;
        return { k: 'arr', ...(over.len ? { len: over.len } : {}), safe: false };
      }
      case 'index': {
        const of = this.av(e.of, deeper);
        const index = this.av(e.index, deeper);
        if (of?.k !== 'arr') return undefined;
        let inBounds = false;
        if (of.len && index?.k === 'num' && Number.isFinite(index.lo) && Number.isFinite(index.hi)) inBounds = this.checkIndex(e, of.len, index, cx);
        const elem = made(of.elem);
        return elem ? { ...picked(elem), safe: of.safe && index?.k === 'num' && index.safe && index.int && inBounds } : elem;
      }
    }
  }

  /** A lazily evaluated local or argument: evaluated once, where first read, with the guards of both places. */
  private lazy(e: Expr, cx: Cx, block?: Home): Lazy {
    // While it is being analysed it reads as unknown, as a value that could read itself would.
    let state: 'new' | 'running' | 'done' = 'new';
    let v: AV | undefined;
    // Its home: the block that made it, or else that of the remembered value it was made in.
    const made = this.scope;
    const home = (): Home | undefined => (block?.active ? block : made.settled ? made.home() : undefined);
    const force = (guards: Deps): AV | undefined => {
      if (state !== 'new') return v;
      if (this.live >= LAZY_LIVE) {
        const h = home();
        if (this.defers(h)) throw new Deferred(h, () => { force(guards); });
      }
      state = 'running';
      const outer = this.scope, scope: Scope = this.scope = { settled: false, home };
      try {
        v = this.av(e, guards.size ? { ...cx, guards: union(cx.guards, guards) } : cx);
        state = 'done';
        scope.settled = true;
      } finally {
        this.scope = outer;
        // Abandoned for a value deferred further out: analysed again when it is read again.
        if (state === 'running') state = 'new';
      }
      return v;
    };
    return { force };
  }

  private binary(e: Extract<Expr, { kind: 'bin' }>, cx: Cx): AV | undefined {
    if (e.op === 'and' || e.op === 'or') {
      const a = this.av(e.left, cx);
      if (isPoint(a) && ((e.op === 'and' && a.lo === 0) || (e.op === 'or' && a.lo !== 0))) return { ...point(e.op === 'or' ? 1 : 0), safe: a.safe };
      // The right side runs only when the left is true (and) or false (or): narrow it, and it is guarded.
      const inner = this.narrow(e.left, e.op === 'and', { ...cx, guards: union(cx.guards, this.tokens(e.left, a)) });
      if (!inner) return a?.k === 'num' ? { ...point(e.op === 'or' ? 1 : 0), safe: a.safe, deps: a.deps } : undefined;
      const b = this.av(e.right, inner);
      const deps = union(a?.k === 'num' ? a.deps : EMPTY, b?.k === 'num' ? b.deps : EMPTY);
      const safe = a?.k === 'num' && a.safe && b?.k === 'num' && b.safe;
      // Decided by the right side, whatever the left is: `a and 0` is 0, `a or 1` is 1.
      if (b?.k === 'num' && (e.op === 'and' ? b.lo === 0 && b.hi === 0 : b.lo > 0 || b.hi < 0)) return { ...point(e.op === 'or' ? 1 : 0), safe, deps };
      if (isPoint(b) && isPoint(a)) return { ...point(Number(b.lo !== 0)), safe, deps };
      return num(0, 1, { int: true, deps, safe });
    }
    const a = this.av(e.left, cx), b = this.av(e.right, cx);
    if (e.op === 'in') return num(0, 1, { int: true });
    if (e.op === '==' || e.op === '!=' || e.op === '<' || e.op === '<=' || e.op === '>' || e.op === '>=') {
      if (a?.k !== 'num' || b?.k !== 'num') return num(0, 1, { int: true });
      const deps = union(a.deps, b.deps);
      const safe = a.safe && b.safe;
      let decided: boolean | undefined;
      switch (e.op) {
        case '>': decided = a.lo > b.hi ? true : a.hi <= b.lo ? false : undefined; break;
        case '>=': decided = a.lo >= b.hi ? true : a.hi < b.lo ? false : undefined; break;
        case '<': decided = a.hi < b.lo ? true : a.lo >= b.hi ? false : undefined; break;
        case '<=': decided = a.hi <= b.lo ? true : a.lo > b.hi ? false : undefined; break;
        case '==': decided = a.hi < b.lo || a.lo > b.hi ? false : isPoint(a) && isPoint(b) && a.lo === b.lo ? true : undefined; break;
        case '!=': decided = a.hi < b.lo || a.lo > b.hi ? true : isPoint(a) && isPoint(b) && a.lo === b.lo ? false : undefined; break;
      }
      if (decided !== undefined) return { ...point(Number(decided)), safe, deps };
      // Both results are reached when the sides are independent and their ends are reached.
      return num(0, 1, { int: true, exact: a.exact && b.exact && disjoint(a.deps, b.deps) && (e.op !== '==' && e.op !== '!='), deps, safe });
    }
    if (a?.k !== 'num' || b?.k !== 'num') return undefined;
    const int = a.int && b.int;
    const deps = union(a.deps, b.deps);
    const independent = a.exact && b.exact && disjoint(a.deps, b.deps);
    const bounded = (lo: number, hi: number) => Number.isFinite(lo) && Number.isFinite(hi) && Math.max(Math.abs(lo), Math.abs(hi)) < SAFE_MAGNITUDE;
    if (e.op === '+' || e.op === '-') {
      const sign = e.op === '+' ? 1 : -1;
      const lo = sign > 0 ? a.lo + b.lo : a.lo - b.hi, hi = sign > 0 ? a.hi + b.hi : a.hi - b.lo;
      return Number.isNaN(lo) || Number.isNaN(hi) ? undefined : num(lo, hi, { int, exact: independent, deps, safe: a.safe && b.safe && bounded(lo, hi) });
    }
    if (e.op === '*') {
      const ps = [a.lo * b.lo, a.lo * b.hi, a.hi * b.lo, a.hi * b.hi];
      if (ps.some(Number.isNaN)) return undefined;
      const lo = Math.min(...ps), hi = Math.max(...ps);
      return num(lo, hi, { int, exact: independent, deps, safe: a.safe && b.safe && bounded(lo, hi) });
    }
    return undefined;
  }

  private call(e: Extract<Expr, { kind: 'call' }>, cx: Cx): AV | undefined {
    if (e.target) {
      const fn = e.target;
      if (cx.fns.has(fn.name)) return undefined;
      const env = Env.of(fn.binders.map((p, i) => [p, this.lazy(e.args[i]!, cx)]));
      return this.av(fn.body, { env, guards: cx.guards, depth: cx.depth, site: { span: cx.site?.span ?? e.span, fn: fn.name }, fns: new Set([...cx.fns, fn.name]), ...(cx.owner ? { owner: cx.owner } : {}) });
    }
    if (e.fn === 'range' && e.args.length === 2) {
      const a = this.av(e.args[0]!, cx), b = this.av(e.args[1]!, cx);
      if (a?.k !== 'num' || b?.k !== 'num') return undefined;
      // range(a, b) has b - a + 1 elements (none when b < a); past MAX_ARRAY_LENGTH it is an error.
      let d: { lo: number; hi: number; exact: boolean };
      // Only cancel a direct integer offset on the same range endpoint. Successful
      // range endpoints are whole numbers. General affine cancellation is unsound
      // for IEEE doubles, e.g. (x + 0.2) - x can differ from 0.2.
      const [start, end] = e.args;
      if (start?.kind === 'ref' && end?.kind === 'bin' && (end.op === '+' || end.op === '-')
          && end.left.kind === 'ref' && end.left.name === start.name && end.right.kind === 'num'
          && Number.isSafeInteger(end.right.value)
          && Math.max(Math.abs(a.lo), Math.abs(a.hi)) + Math.abs(end.right.value) <= Number.MAX_SAFE_INTEGER) {
        const delta = end.op === '+' ? end.right.value : -end.right.value;
        d = { lo: delta, hi: delta, exact: true };
      } else d = { lo: b.lo - a.hi, hi: b.hi - a.lo, exact: a.exact && b.exact && disjoint(a.deps, b.deps) };
      if (!Number.isFinite(d.lo) || !Number.isFinite(d.hi)) return undefined;
      const clamp = (n: number) => Math.min(MAX_ARRAY_LENGTH, Math.max(0, Math.floor(n) + 1));
      const deps = union(a.deps, b.deps);
      const len: Len = { min: clamp(Math.ceil(d.lo)), max: clamp(d.hi), exact: d.exact && a.exact && b.exact, deps };
      const elem = num(a.lo, b.hi, { int: true, exact: a.exact && b.exact && len.min >= 1, deps, safe: true });
      const safe = a.safe && b.safe && a.int && b.int && Math.max(0, Math.floor(d.hi) + 1) <= MAX_ARRAY_LENGTH;
      return { k: 'arr', len, elem, safe };
    }
    const args = e.args.map(a => this.av(a, cx));
    if (e.fn === 'len' && args.length === 1) {
      const xs = args[0];
      if (xs?.k !== 'arr' || !xs.len) return num(0, MAX_ARRAY_LENGTH, { int: true, safe: xs?.k === 'arr' && xs.safe });
      const l = xs.len;
      return num(l.min, l.max, { int: true, exact: l.exact, deps: l.deps, safe: xs.safe });
    }
    if (args.length === 1 && needsElement(e.fn) && args[0]?.k === 'arr' && args[0].len) this.checkEmpty(e, args[0].len, cx);
    if (e.fn === 'isNone' || e.fn === 'all' || e.fn === 'any') return num(0, 1, { int: true });
    // Text of a number (#551) always fits a string; a join can be too long.
    if (e.fn === 'text') return { k: 'str', safe: args[0]?.k === 'num' && args[0].safe };
    if (e.fn === 'join') return { k: 'str', safe: false };
    if (!args.length || args.some(a => a?.k !== 'num')) return undefined;
    const xs = args as Num[];
    const deps = xs.reduce((d, x) => union(d, x.deps), EMPTY);
    const safe = xs.every(x => x.safe);
    const independent = xs.every(x => x.exact) && xs.reduce((n, x) => n + followed(x.deps), 0) === followed(deps);
    if ((e.fn === 'min' || e.fn === 'max') && xs.length >= 2) {
      const pick = e.fn === 'min' ? Math.min : Math.max;
      return num(pick(...xs.map(x => x.lo)), pick(...xs.map(x => x.hi)), { int: xs.every(x => x.int), exact: independent, deps, safe });
    }
    if ((e.fn === 'floor' || e.fn === 'ceil' || e.fn === 'round') && xs.length === 1) {
      const f = Math[e.fn];
      return num(f(xs[0]!.lo), f(xs[0]!.hi), { int: true, exact: xs[0]!.exact, deps, safe });
    }
    return undefined;
  }

  private conditional(e: Extract<Expr, { kind: 'if' }>, cx: Cx): AV | undefined {
    let rest: Cx | null = cx;
    const taken: { v: AV | undefined; skip: boolean }[] = [];
    let decidedAll = true;
    let safe = true;
    let two: Num | undefined;
    let condDeps: Deps = EMPTY;
    for (let i = 0; i < e.args.length - 1 && rest; i += 2) {
      const c = this.av(e.args[i]!, rest);
      if (c?.k !== 'num' || !c.safe) safe = false;
      const branch = e.args[i + 1]!;
      if (c?.k === 'num' && c.lo === c.hi && Number.isFinite(c.lo)) {
        if (c.lo === 0) continue;
        taken.push({ v: this.av(branch, rest), skip: branch.kind === 'skip' });
        rest = null;
        break;
      }
      decidedAll = false;
      if (c?.k === 'num') { condDeps = union(condDeps, c.deps); if (e.args.length === 3) two = c; }
      const guards = union(rest.guards, this.tokens(e.args[i]!, c));
      const yes = this.narrow(e.args[i]!, true, { ...rest, guards });
      if (yes) taken.push({ v: this.av(branch, yes), skip: branch.kind === 'skip' });
      rest = this.narrow(e.args[i]!, false, { ...rest, guards });
    }
    if (rest) { const last = e.args[e.args.length - 1]!; taken.push({ v: this.av(last, rest), skip: last.kind === 'skip' }); }
    const values = taken.filter(t => !t.skip);
    if (!values.length) return undefined;
    let v = values[0]!.v;
    if (values.length > 1 || !decidedAll) {
      // Both branches of `if c then a else b` are reached when c can be either (its ends are 0 and not 0, both reached).
      const twoWay = !!two && two.exact && (two.lo === 0 || two.hi === 0) && (two.lo !== 0 || two.hi !== 0) && taken.length === 2;
      for (let i = 1; i < values.length && v; i++) v = hull(v, values[i]!.v, twoWay && disjointFrom(v, values[i]!.v, condDeps), condDeps);
      // One branch left after a live condition: reached only for some inputs, so its ends may not be.
      if (values.length === 1) v = hull(v, v, false, condDeps);
    }
    return v ? { ...v, safe: v.safe && safe } : v;
  }

  private loopFor(e: Extract<Expr, { kind: 'for' }>, cx: Cx): AV | undefined {
    const source = this.av(e.source, cx);
    const src = source?.k === 'arr' ? source : undefined;
    const filtered = !!e.filter || leavesOut(e.body);
    if (src?.len && src.len.max === 0)
      return { k: 'arr', len: { min: 0, max: 0, exact: src.len.exact, deps: src.len.deps }, safe: src.safe && !filtered };
    const env = Env.of([[e.name, known(made(src?.elem))]], cx.env);
    let inner: Cx | null = { ...cx, env, guards: union(cx.guards, eachOf(src?.len)) };
    let filter: AV | undefined;
    if (e.filter) {
      filter = this.av(e.filter, inner);
      const guards = union(inner.guards, this.tokens(e.filter, filter));
      inner = isPoint(filter) && filter.lo === 0 ? null : this.narrow(e.filter, true, { ...inner, guards });
    }
    const body = inner ? this.av(e.body, inner) : undefined;
    if (!src) return undefined;
    const len: Len | undefined = src.len && (filtered ? { min: 0, max: src.len.max, exact: false, deps: src.len.deps, ...(src.len.loose ? { loose: true } : {}) } : src.len);
    const elem = body && (filtered ? hull(body, body, false) : body);
    const safe = src.safe && !filtered && !!body && body.safe;
    return { k: 'arr', ...(len ? { len } : {}), ...(elem ? { elem } : {}), safe };
  }

  /** What a condition reads, for guards: the inputs it depends on and the names in it. */
  private tokens(c: Expr, v: AV | undefined): Deps {
    const out = namesIn(c).add(SOMETIMES);
    // A condition with one value lets the expression run always, or never.
    if (!isPoint(v)) out.add(MAYBE_NEVER);
    if (v?.k === 'num') { copied += v.deps.size; for (const d of v.deps) out.add(d); }
    return out;
  }

  /** The context where `c` is `truth`: lengths narrowed by `len(xs)` tests; null when that can't happen. */
  private narrow(c: Expr, truth: boolean, cx: Cx): Cx | null {
    if (c.kind === 'not') return this.narrow(c.arg, !truth, cx);
    if (c.kind === 'bin' && (c.op === 'and' || c.op === 'or')) {
      if ((c.op === 'and') !== truth) return cx;
      const left = this.narrow(c.left, truth, cx);
      return left && this.narrow(c.right, truth, left);
    }
    if (c.kind !== 'bin' || !(c.op in NEGATE)) return cx;
    const isLen = (x: Expr): x is Extract<Expr, { kind: 'call' }> => x.kind === 'call' && !x.target && x.fn === 'len' && x.args.length === 1 && (x.args[0]!.kind === 'ref' || x.args[0]!.kind === 'arrayRef');
    const [call, other, op] = isLen(c.left) ? [c.left, c.right, c.op] : isLen(c.right) ? [c.right, c.left, FLIP[c.op]!] : [undefined, undefined, undefined];
    if (!call || !other || !op) return cx;
    const k = this.av(other, cx);
    if (!isPoint(k)) return cx;
    const test = lengthTest(truth ? op : NEGATE[op]!, k.lo);
    const target = call.args[0] as Extract<Expr, { kind: 'ref' | 'arrayRef' }>;
    const xs = this.av(target, cx);
    const current = xs?.k === 'arr' ? xs : undefined;
    const len = current?.len ?? { min: 0, max: MAX_ARRAY_LENGTH, exact: false, deps: EMPTY };
    let min = len.min, max = len.max;
    if (test) { min = Math.max(min, test.min); max = Math.min(max, test.max); }
    else { // != k
      const ne = truth ? op === '!=' : op === '==';
      if (!ne) return cx;
      if (k.lo === min) min++;
      if (k.lo === max) max--;
    }
    if (min > max) return null;
    const key = target.kind === 'ref' && cx.env.get(target.name) ? target.name : '@' + target.name;
    const narrowed: Arr = { k: 'arr', len: { min, max, exact: false, deps: len.deps, ...(len.loose ? { loose: true } : {}) }, ...(current?.elem ? { elem: current.elem } : {}), safe: current?.safe ?? false };
    return { ...cx, env: Env.of([[key, known(narrowed)]], cx.env) };
  }

  /** For `xs[len(xs) - k]` with a whole constant k ≥ 1 and the same array name on both sides: k. */
  private fromEnd(e: Extract<Expr, { kind: 'index' }>, cx: Cx): number | undefined {
    const i = e.index;
    if (i.kind !== 'bin' || i.op !== '-' || i.left.kind !== 'call' || i.left.target || i.left.fn !== 'len' || i.left.args.length !== 1) return undefined;
    const arg = i.left.args[0]!;
    const named = (x: Expr) => (x.kind === 'ref' || x.kind === 'arrayRef') && !x.name.startsWith('#');
    if (!named(arg) || !named(e.of) || (arg as { name: string }).name !== (e.of as { name: string }).name) return undefined;
    const k = this.av(i.right, cx);
    return isPoint(k) && Number.isInteger(k.lo) && k.lo >= 1 ? k.lo : undefined;
  }

  /** CALC-NESTED "Checks" for `xs[i]`: an error when it is always outside, a warning when it can be. Returns whether it is always inside. */
  private checkIndex(e: Extract<Expr, { kind: 'index' }>, len: Len, i: Num, cx: Cx): boolean {
    const inside = i.lo >= 0 && i.hi <= len.min - 1;
    if (!this.check || len.loose) return inside;
    const name = arrayName(e.of);
    const at = name === 'the array' ? 'this index' : `${name}[${show(e.index)}]`;
    let message: string | undefined;
    let severity: 'error' | 'warning' = 'error';
    if (i.lo === i.hi && !Number.isInteger(i.lo)) message = `${name === 'the array' ? `the index ${i.lo}` : at} never reads an element: an index must be a whole number${e.index.kind === 'num' || name === 'the array' ? '' : ` (it is always ${i.lo})`}`;
    else if (i.hi < 0 || i.lo > len.max - 1) {
      message = len.max === 0 ? `${at} is always outside ${name}, which is always empty`
        : `${at} is always outside ${name}: the index is ${rangeText(i.lo, i.hi)}, and ${name} has ${lenText(len)}`;
    } else if (!inside && len.exact && this.fromEnd(e, cx) !== undefined) {
      // `xs[len(xs) - k]`: the index follows the length, so it is outside exactly when xs has fewer than k elements.
      const k = this.fromEnd(e, cx)!;
      if (len.min < k && disjoint(union(len.deps, namesIn(e.of)), cx.guards)) {
        severity = 'warning';
        message = `${at} can be outside ${name}: ${name} has ${lenText(len)}, so ${k === 1 ? `the index is -1 when ${name} is empty` : `the index is negative when ${name} has fewer than ${k} elements`}`;
      }
    } else if (!inside && i.exact && len.exact && disjoint(i.deps, len.deps)) {
      const touched = union(union(i.deps, len.deps), union(namesIn(e.index), namesIn(e.of)));
      if (disjoint(touched, cx.guards)) {
        severity = 'warning';
        message = `${at} can be outside ${name}: the index is ${rangeText(i.lo, i.hi)}, and ${name} has ${lenText(len)}`;
      }
    }
    if (severity === 'error' && cx.guards.has(MAYBE_NEVER)) severity = 'warning';
    if (message) this.report('index', severity, message, e.index.span, cx);
    return inside;
  }

  /**
   * `mean`, `min` and `max` of one array fail when it is empty (#547): a warning when it always is, or can be.
   * Never an error, since the page still works for other inputs. Nothing is said under any condition, nor in a
   * loop's body, which may not run for an empty array: whether those are guards can't always be told.
   */
  private checkEmpty(e: Extract<Expr, { kind: 'call' }>, len: Len, cx: Cx): void {
    if (this.check !== 'all' || len.loose || len.deps.has(PICKED) || len.min > 0 || cx.guards.has(SOMETIMES)) return;
    const name = arrayName(e.args[0]!), needs = `${e.fn} needs at least one element`;
    if (len.max === 0) return this.report('empty', 'warning', `${name} is always empty; ${needs}`, e.span, cx);
    if (!len.exact) return;
    const fix = !/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(name) ? 'name it and test its len first' : `guard it: if len(${name}) == 0 then none else ${e.fn}(${name})`;
    this.report('empty', 'warning', `${name} can be empty; ${needs} (${fix})`, e.span, cx);
  }

  /** Reports a problem at `at`, or at the outermost call that causes it, once. */
  private report(check: 'index' | 'empty', severity: 'error' | 'warning', message: string, at: Span, cx: Cx): void {
    const place = `${check}:${at.block}:${at.start}:${at.end}`;
    // Found again, now where it runs for every input: the diagnostic there is becomes an error.
    const again = (found: Diagnostic): void => { if (severity === 'error') found.severity = 'error'; };
    if (cx.site) {
      const found = this.plain.get(place);
      if (found) return again(found);
      message = `in ${authored(cx.site.fn)}(…): ${message}`;
    }
    const span = cx.site?.span ?? at;
    const key = `${span.block}:${span.start}:${span.end}:${message}`;
    const found = this.reported.get(key);
    if (found) return again(found);
    const diagnostic: Diagnostic = { severity, message, span, ...(cx.owner ? { name: cx.owner } : {}) };
    this.reported.set(key, diagnostic);
    if (!cx.site) this.plain.set(place, diagnostic);
    this.diagnostics.push(diagnostic);
  }
}

/** Whether two branch values depend on nothing in common with the condition (so the union's ends are reached). */
function disjointFrom(a: AV | undefined, b: AV | undefined, deps: Deps): boolean {
  const of = (v: AV | undefined): Deps => (v?.k === 'num' ? v.deps : v?.k === 'arr' ? v.len?.deps ?? EMPTY : EMPTY);
  return disjoint(of(a), deps) && disjoint(of(b), deps);
}

function toRange(v: AV | undefined): LengthRange | undefined {
  if (v?.k !== 'arr' || !v.len) return undefined;
  const element = v.elem?.k === 'arr' ? toRange(v.elem) : undefined;
  return { min: v.len.min, max: v.len.max, ...(element ? { element } : {}) };
}

/** Whether a `for` body can leave its element out (#396): a skip in a tail position. */
function leavesOut(e: Expr): boolean {
  if (e.kind === 'skip') return true;
  if (e.kind === 'if') return e.args.some((a, i) => (i % 2 === 1 || i === e.args.length - 1) && leavesOut(a));
  if (e.kind === 'block') return leavesOut(e.result);
  return false;
}

/** Writable arrays and array leaves of record inputs, shared by length analysis and folding. */
export function arrayInputDeclarations(program: Program) {
  const arrayInputs = new Map<string, { range?: Range; constraint?: InputConstraint }>(
    (program.arrayInputs ?? []).map(i => [i.name, i]));
  // Array leaves of input records have no separate writable declaration.
  function recordArrays(root: string, shape: Shape, schema?: InputConstraint): void {
    for (const [key, field] of shape) {
      const name = root + '.' + key;
      const c = schema?.kind === 'record' ? schema.fields.get(key) : undefined;
      if (field instanceof Map) recordArrays(name, field, c);
      else if (field !== 'number' && field !== 'string') arrayInputs.set(name, c ? { constraint: c } : {});
    }
  }
  for (const r of program.recordInputs ?? []) recordArrays(r.name, r.shape, r.constraint);
  return arrayInputs;
}

/** The analysis's view of a parsed (and simplified) program. */
export function programWorld(program: Program): World {
  const defs = new Map(program.definitions.map(d => [d.name, d]));
  const arrayInputs = arrayInputDeclarations(program);
  return {
    input: name => { const d = defs.get(name); return d?.kind === 'input' ? d.text ? { text:true } : (d.range ? { range: d.range } : {}) : undefined; },
    value: name => { const d = defs.get(name); return d?.kind === 'value' ? (d.expr.kind === 'num' ? d.expr.value : d.expr) : undefined; },
    array: name => (arrayInputs.has(name) ? undefined : program.arrays?.get(name)),
    arrayInput: name => arrayInputs.get(name),
  };
}

/**
 * Last resort: MAX_LIVE keeps the analysis within the stack, but a host can call from deep in its
 * own. An analysis that runs out of stack knows nothing more, and never throws for it.
 */
function unlessOverflow<T>(run: () => T, otherwise: () => T): T {
  try { return run(); }
  catch (e) {
    if (!isStackOverflow(e)) throw e;
    unions = 0;
    return otherwise();
  }
}

const analyses = new WeakMap<Program, LengthAnalysis>();
/** One shared analysis per program, for `lengthOf` questions about its names. */
function analysisOf(program: Program): LengthAnalysis {
  let a = analyses.get(program);
  if (!a) analyses.set(program, a = new LengthAnalysis(programWorld(program), { budget: 100_000 }));
  return a;
}

/** The lengths a document array name can have (an array name, a record's array field such as `b.rates`, or an array input). */
export function lengthOf(program: Program, name: string): LengthRange | undefined {
  if (program.names.get(name)?.kind !== 'array' || program.broken.has(name)) return undefined;
  // The shared analysis is left half done by an overflow: the next question starts a new one.
  return unlessOverflow(() => analysisOf(program).lengthOfName(name), () => { analyses.delete(program); return undefined; });
}

/**
 * The lengths of a `rows=` expression (CALC-NESTED "Lengths"). An array input holds what its checkbox
 * group offers, which calc doesn't see: up to MAX_ARRAY_INPUT_LENGTH members is too loose to warn
 * about a limit, so a length that comes from one has no bound here.
 */
export function possibleLength(program: Program, e: Expr): LengthRange | undefined {
  const r = unlessOverflow(() => new LengthAnalysis(programWorld(program)).lengthAndSource(e), () => undefined);
  return r && !r.loose ? r.range : undefined;
}

/**
 * The checks over a whole program (CALC-NESTED "Checks"): errors for indexes always outside, warnings for ones
 * that can be, and for `mean`, `min` or `max` of an array that can be empty.
 */
export function checkLengths(program: Program, budget = 200_000): Diagnostic[] {
  if (!program.definitions.some(d => d.kind === 'value' && hasCheck(d.expr)) && ![...(program.arrays?.values() ?? [])].some(hasCheck)
    && ![...(program.functions?.values() ?? [])].some(f => hasCheck(f.body))) return [];
  const a = new LengthAnalysis(programWorld(program), { budget, check: 'all' });
  // The problems found before running out of stack stand: each is about one place.
  return unlessOverflow(() => {
    for (const fn of program.functions?.values() ?? []) if (hasIndex(fn.body)) a.analyseFunction(fn);
    // In document order, so each name's analysis finds the names it reads already done.
    for (const [name, info] of program.names) if (info.kind === 'array' || info.kind === 'value') a.doc(name);
    for (const d of program.definitions) if (d.kind === 'value') a.doc(d.name);
    return a.diagnostics;
  }, () => a.diagnostics);
}

/** Index checks over one expression in document scope, such as an assertion's (#553), with the same wording as `checkLengths`. */
export function checkIndexes(program: Program, e: Expr, budget = 200_000): Diagnostic[] {
  if (!hasIndex(e)) return [];
  const a = new LengthAnalysis(programWorld(program), { budget, check: 'indexes' });
  return unlessOverflow(() => { a.lengthAndSource(e); return a.diagnostics; }, () => a.diagnostics);
}

/** The built-ins that fail for an empty array (`sum` of one is 0). */
const needsElement = (fn: string): boolean => fn === 'mean' || fn === 'min' || fn === 'max';

/** Whether an expression (or a function it calls) indexes an array. */
const hasIndex = finder(() => false);
/** The same, or takes the `mean`, `min` or `max` of an array: only then are there checks to make. */
const hasCheck = finder(e => e.args.length === 1 && needsElement(e.fn));

function finder(builtin: (e: Extract<Expr, { kind: 'call' }>) => boolean): (e: Expr, depth?: number) => boolean {
  const known = new WeakMap<object, boolean>();
  return function find(e: Expr, depth = 0): boolean {
    const cached = known.get(e);
    if (cached !== undefined) return cached;
    if (depth > 200) return true;
    let r: boolean;
    if (e.kind === 'index') r = true;
    else if (e.kind === 'arrayRef') r = !!e.cell.expr && find(e.cell.expr, depth + 1);
    else if (e.kind === 'call' && (e.target ? find(e.target.body, depth + 1) : builtin(e))) r = true;
    else {
      const kids: Expr[] = e.kind === 'bin' || e.kind === 'coalesce' ? [e.left, e.right] : e.kind === 'not' || e.kind === 'neg' ? [e.arg] : e.kind === 'call' || e.kind === 'if' ? e.args
        : e.kind === 'block' ? [...e.defs.map(d => d.expr), e.result] : e.kind === 'record' ? e.fields.map(f => f.expr) : e.kind === 'field' ? [e.of]
        : e.kind === 'with' ? [e.base, e.rec] : e.kind === 'array' ? e.items
        : e.kind === 'for' ? [e.source, ...(e.filter ? [e.filter] : []), e.body] : e.kind === 'loop' ? [e.init, e.over, e.body] : [];
      r = kids.some(k => find(k, depth + 1));
    }
    known.set(e, r);
    return r;
  };
}
