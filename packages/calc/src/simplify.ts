import { arrayFunction, builtin, constant, MAX_ARRAY_LENGTH, readsNoArray } from './builtins.js';
import { Budget, evaluateDisplay, isStackOverflow } from './evaluate.js';
import { arrayInputDeclarations, LengthAnalysis, type World } from './lengths.js';
import { textCost } from './text.js';
import { DEFAULT_LIMITS, MAX_STRING_BYTES, type Definition, type Expr, type Program, type Range, type Span, type UserFunction } from './types.js';

/** A missing number (#547) among proven values: a constant like any other. */
const NONE: unique symbol = Symbol('none');
type Scalar = number | string | typeof NONE;
type Fact = { value?: Scalar; range?: Range; size?: Range };
type Simplified = { expr: Expr; deps: ReadonlySet<string>; constant?: number };
const facts = new WeakMap<Program, ReadonlyMap<string, Fact>>();
/**
 * The deepest a function, or an expression calling one, may nest (#275): the default evaluation
 * limit. It is structural, independent of a host's limits, and keeps every pass within the stack.
 */
export const MAX_NESTING = DEFAULT_LIMITS.maxDepth * 5;

/**
 * An upper bound on how deeply evaluating an expression nests, counted as the evaluator counts
 * (#275). A call adds its function's depth to its deepest argument, since
 * a parameter's argument is evaluated where the body reads it; a reference to a local adds the
 * local's depth. Unused locals count too, since the simplifier's passes walk them; the result is
 * also a bound on how deeply those passes recurse. Each function's depth is measured once, at its definition, so this never
 * follows a call.
 */
export function nesting(e: Expr, local: ReadonlyMap<string, number>): number {
  const n = (x: Expr): number => nesting(x, local);
  switch (e.kind) {
    case 'num':
    case 'none':
    case 'str':
    case 'skip': return 1;
    case 'ref': return 1 + (local.get(e.name) ?? 0);
    case 'neg':
    case 'not': return 1 + n(e.arg);
    case 'if': return 1 + Math.max(...e.args.map(n));
    case 'coalesce':
    case 'bin': return 1 + Math.max(n(e.left), n(e.right));
    case 'call': return 1 + (e.target?.depth ?? 0) + Math.max(0, ...e.args.map(n));
    case 'array': return 1 + Math.max(0, ...e.items.map(n));
    // A document array is evaluated in document scope, where no local is visible (#376).
    case 'arrayRef': return 1 + (e.cell.expr ? byArray(e.cell.expr, arrayNesting, x => nesting(x, new Map())) : 0);
    case 'for': {
      const inner = new Map(local).set(e.name, 0);
      return 1 + Math.max(n(e.source), ...(e.filter ? [nesting(e.filter, inner)] : []), nesting(e.body, inner));
    }
    case 'loop': return 1 + Math.max(n(e.init), n(e.over), nesting(e.body, new Map(local).set(e.state, 0).set(e.name, 0)));
    case 'block': {
      // An unused local is never evaluated, but static passes (cost, preparation) still walk it.
      const scope = new Map(local);
      let deepest = 0;
      for (const d of e.defs) {
        const depth = nesting(d.expr, scope);
        scope.set(d.name, depth);
        deepest = Math.max(deepest, depth);
      }
      return 1 + Math.max(deepest, nesting(e.result, scope));
    }
    case 'record': return 1 + Math.max(...e.fields.map(f => n(f.expr)));
    case 'field': return 1 + n(e.of);
    case 'index': return 1 + Math.max(n(e.of), n(e.index));
    case 'with': return 1 + Math.max(n(e.base), n(e.rec));
  }
}

/** Whether an expression calls a user function. */
function callsFunction(e: Expr): boolean {
  if (e.kind === 'call' && e.target) return true;
  if (e.kind === 'block') return e.defs.some(d => callsFunction(d.expr)) || callsFunction(e.result);
  return children(e).some(callsFunction);
}
/** Functions prepared against a program's constants (#275), shared by its definitions and bindings. */
const preparedFunctions = new WeakMap<Program, Map<string, UserFunction>>();
/**
 * Functions whose bodies are already prepared: prepared functions and their specialised or
 * projected copies (#316). A copy keeps its function's name but not its meaning, so it is never
 * looked up by name again.
 */
const ready = new WeakSet<UserFunction>();
/** At most this many specialised copies per expression; further calls keep the prepared function. */
const MAX_SPECIALISATIONS = 64;
const bodyCosts = new WeakMap<UserFunction, number>();
/** Document arrays simplified against a program's facts (#376), shared by its definitions and bindings. */
const simplifiedArrays = new WeakMap<ReadonlyMap<string, Fact>, Map<Expr, Expr>>();
function arraysSimplified(known: ReadonlyMap<string, Fact>): Map<Expr, Expr> {
  let m = simplifiedArrays.get(known);
  if (!m) simplifiedArrays.set(known, m = new Map());
  return m;
}
/** A prepared function's body reduced to one field and simplified, per field (#351). */
const projections = new WeakMap<UserFunction, Map<string, Expr>>();
/**
 * Steps left for trying to fold closed expressions with no static cost (#336), per preparation
 * budget: at most what that budget had when the first trial ran, failed trials included.
 */
const trialAllowance = new WeakMap<Budget, number>();
/**
 * An upper bound on evaluation steps, as for `if` and blocks. A call adds its function's body once
 * per call (arguments are evaluated at most once); there is no recursion, so this ends (#275).
 */
const cost = (e: Expr): number => {
  // A for charges its filter and body once per element. They are measured once here: measuring
  // them again for the per-element charge made nested loops exponential (#397 review).
  if (e.kind === 'for') {
    const each = 1 + (e.filter ? cost(e.filter) : 0) + cost(e.body);
    // An empty source never runs the body. Avoid 0 * Infinity for a string comparison.
    const count = arrayLength(e.source);
    return (e.steps ?? 1) + cost(e.source) + (count && count * each);
  }
  // fold/scan (#451): the initial value once, then a step and the body per element.
  // A record state also costs a step per field copied, for the initial value and each element (#482).
  if (e.kind === 'loop') {
    const f = e.stateFields ?? 0, count = arrayLength(e.over);
    return (e.steps ?? 1) + cost(e.init) + f + cost(e.over) + (count && count * (1 + cost(e.body) + f));
  }
  return (e.steps ?? 1) + children(e).reduce((n, c) => n + cost(c), 0)
    + (e.kind === 'bin' && e.op !== 'in' ? (e.compareArrays ? arrayCompareCost(e) : e.compareSteps ?? 0) : 0)
    + (e.kind === 'call' && e.target ? bodyCost(e.target) : 0)
    + arrayCost(e);
};
/**
 * Steps an array operation adds for its elements (#376), as the evaluator charges them: one per
 * element made or read, and a `for`'s filter and body once per element. The length is the
 * literal's when known, otherwise the most an array can have.
 */
function arrayCost(e: Expr): number {
  // A for is charged in cost() itself.
  if (e.kind === 'array') return e.items.length;
  // Membership (#423): a step per element compared, and the field comparisons of each.
  if (e.kind === 'bin' && e.op === 'in') { const n = arrayLength(e.right); return n && n * (1 + (e.compareSteps ?? 0)); }
  if (e.kind === 'arrayRef') return e.cell.expr ? byArray(e.cell.expr, arrayCosts, cost) : 0;
  if (e.kind === 'call' && !e.target && (e.fn === 'text' || e.fn === 'join')) return textCost(e, MAX_STRING_BYTES);
  if (e.kind === 'call' && !e.target && ((arrayFunction(e.fn) && !readsNoArray(e.fn)) || ((e.fn === 'min' || e.fn === 'max') && e.args.length === 1)))
    return e.fn === 'range' || !e.args.length ? MAX_ARRAY_LENGTH : arrayLength(e.args[0]!); // no argument: a call to a broken function of this name
  return 0;
}
/** `==` on arrays (#507): a step for the lengths, then a step and the element comparison per pair. */
function arrayCompareCost(e: Extract<Expr, { kind: 'bin' }>): number {
  const count = Math.min(arrayLength(e.left), arrayLength(e.right));
  return 1 + (count && count * (1 + (e.compareSteps ?? 0)));
}
/** The most elements `e` can have, if it is an array. */
function arrayLength(e: Expr): number {
  // A loop, not recursion: a chain of arrays built from one another is as long as the document.
  for (;;) {
    if (e.kind === 'array') return e.items.length;
    if (e.kind === 'for') e = e.source;
    else if (e.kind === 'loop' && e.mode === 'scan') e = e.over;
    else if (e.kind === 'arrayRef' && e.cell.expr) e = e.cell.expr;
    else return MAX_ARRAY_LENGTH;
  }
}
function bodyCost(fn: UserFunction): number {
  let c = bodyCosts.get(fn);
  if (c === undefined) bodyCosts.set(fn, c = cost(fn.body));
  return c;
}
const children = (e: Expr): Expr[] => e.kind === 'bin' || e.kind === 'coalesce' ? [e.left, e.right]
  : e.kind === 'not' || e.kind === 'neg' ? [e.arg] : e.kind === 'call' || e.kind === 'if' ? e.args
  : e.kind === 'block' ? [...e.defs.map(d => d.expr), e.result]
  : e.kind === 'record' ? e.fields.map(f => f.expr) : e.kind === 'field' ? [e.of] : e.kind === 'index' ? [e.of, e.index]
  : e.kind === 'with' ? [e.base, e.rec]
  : e.kind === 'array' ? e.items : e.kind === 'for' ? [e.source, ...(e.filter ? [e.filter] : []), e.body]
  : e.kind === 'loop' ? [e.init, e.over, e.body] : [];

/**
 * A document array's expression and the arrays it reads, directly, through other arrays or in the
 * bodies of the functions it calls, each after the arrays its own expression reads, so `array` comes
 * last. Arrays `done` holds are skipped with everything they read. An array reads the one before
 * it through a reference that carries that array's whole expression, so a chain of arrays, each
 * built from the one before, nests one level per array: walking it by recursion overflowed the
 * stack on long chains. This walk keeps its own stack, and looks at a shared node once.
 */
function arraysRead(array: Expr, done: (array: Expr) => boolean): Expr[] {
  const order: Expr[] = [];
  const seen = new Set<Expr>([array]);
  // A node to look into, or an array whose expression has been looked into once it is popped.
  const stack: { e: Expr; exit?: true }[] = [{ e: array, exit: true }, { e: array }];
  const push = (x: Expr): void => { if (!seen.has(x)) { seen.add(x); stack.push({ e: x }); } };
  while (stack.length) {
    const top = stack.pop()!;
    if (top.exit) { order.push(top.e); continue; }
    const x = top.e;
    if (x.kind === 'arrayRef') {
      const read = x.cell.expr;
      if (read && !done(read) && !seen.has(read)) { seen.add(read); stack.push({ e: read, exit: true }, { e: read }); }
      continue;
    }
    if (x.kind === 'call' && x.target) push(x.target.body);
    for (const c of children(x)) push(c);
  }
  return order;
}

/**
 * A per-array result of a recursive pass, memoised by the array's expression (expression nodes never
 * change once built). The arrays an array reads are computed first, in the order arraysRead gives,
 * so the pass recurses into each array's own expression only, and finds the arrays below it in `memo`.
 */
function byArray<T>(array: Expr, memo: WeakMap<Expr, T>, pass: (e: Expr) => T): T {
  const cached = memo.get(array);
  if (cached !== undefined) return cached;
  for (const x of arraysRead(array, a => memo.has(a))) if (!memo.has(x)) memo.set(x, pass(x));
  return memo.get(array)!;
}
const arrayNesting = new WeakMap<Expr, number>();
const arrayCosts = new WeakMap<Expr, number>();
const arrayReferences = new WeakMap<Expr, ReadonlySet<string>>();

/**
 * Free references remaining after simplification; block locals are bound (source validation happens
 * before this pass). A call adds the document names its function reads, whatever the caller binds:
 * the body has its own scope (#275). A call to a function with an error depends on its name.
 */
function references(e: Expr, out = new Set<string>(), bound: ReadonlySet<string> = new Set()): Set<string> {
  if (e.kind === 'ref') { if (!bound.has(e.name)) out.add(e.name); return out; }
  // A document array reads document names, whatever the reader binds (#376).
  if (e.kind === 'arrayRef') { if (e.cell.expr) for (const n of byArray(e.cell.expr, arrayReferences, x => references(x))) out.add(n); return out; }
  if (e.kind === 'call') {
    if (e.target) for (const name of e.target.free) out.add(name);
    else if (!builtin(e.fn) && !arrayFunction(e.fn)) out.add(e.fn); // an array function (#376) reads no name
  }
  if (e.kind === 'block') {
    const inner = new Set(bound);
    for (const d of e.defs) { references(d.expr, out, inner); inner.add(d.name); }
    return references(e.result, out, inner);
  }
  if (e.kind === 'for') {
    references(e.source, out, bound);
    const inner = new Set(bound).add(e.name);
    if (e.filter) references(e.filter, out, inner);
    return references(e.body, out, inner);
  }
  if (e.kind === 'loop') {
    references(e.init, out, bound);
    references(e.over, out, bound);
    return references(e.body, out, new Set(bound).add(e.state).add(e.name));
  }
  for (const c of children(e)) references(c, out, bound);
  return out;
}

/**
 * Whether `references(e)` holds any name. The simplifier asks at every level of a tree it rebuilds; this stops at the
 * first name instead of walking all of a long live expression each time (#677).
 */
function live(e: Expr, bound: ReadonlySet<string> = new Set()): boolean {
  switch (e.kind) {
    case 'ref': return !bound.has(e.name);
    case 'arrayRef': return references(e).size > 0;
    case 'block': {
      const inner = new Set(bound);
      return e.defs.some(d => { const found = live(d.expr, inner); inner.add(d.name); return found; }) || live(e.result, inner);
    }
    case 'for': {
      const inner = new Set(bound).add(e.name);
      return live(e.source, bound) || (e.filter !== undefined && live(e.filter, inner)) || live(e.body, inner);
    }
    case 'loop': return live(e.init, bound) || live(e.over, bound) || live(e.body, new Set(bound).add(e.state).add(e.name));
    case 'call': if (e.target ? e.target.free.size > 0 : !builtin(e.fn) && !arrayFunction(e.fn)) return true;
  }
  return children(e).some(c => live(c, bound));
}

/**
 * The free names of `e`, cached per node: expression nodes are never changed once built, and the
 * simplifier asks again at every level of a tree it rebuilds, which was quadratic (#351).
 */
const freeNames = new WeakMap<Expr, ReadonlySet<string>>();
function free(e: Expr): ReadonlySet<string> {
  const cached = freeNames.get(e);
  if (cached) return cached;
  const out = new Set<string>();
  if (e.kind === 'ref') out.add(e.name);
  else if (e.kind === 'arrayRef') { if (e.cell.expr) for (const n of byArray(e.cell.expr, freeNames, free)) out.add(n); }
  else if (e.kind === 'block') {
    const bound = new Set<string>();
    for (const d of e.defs) { for (const n of free(d.expr)) if (!bound.has(n)) out.add(n); bound.add(d.name); }
    for (const n of free(e.result)) if (!bound.has(n)) out.add(n);
  } else {
    if (e.kind === 'call') {
      if (e.target) for (const name of e.target.free) out.add(name);
      else if (!builtin(e.fn) && !arrayFunction(e.fn)) out.add(e.fn); // an array function (#376) reads no name
    }
    for (const c of children(e)) for (const n of free(c)) out.add(n);
  }
  freeNames.set(e, out);
  return out;
}

/** Locals of `e` that its result needs, directly or through other locals (#217 D2). */
function neededLocals(e: Extract<Expr, { kind: 'block' }>): Set<string> {
  const locals = new Set(e.defs.map(d => d.name));
  const needed = new Set([...references(e.result)].filter(n => locals.has(n)));
  for (let i = e.defs.length - 1; i >= 0; i--) {
    const d = e.defs[i]!;
    if (needed.has(d.name)) for (const n of references(d.expr)) if (locals.has(n)) needed.add(n);
  }
  return needed;
}

/**
 * A function body reduced to one field of the record it returns (#316): that field's expression
 * for a record literal, otherwise a field read on the body's result.
 */
function projectBody(body: Expr, field: string, nameSpan: Span): Expr {
  if (body.kind === 'record') return body.fields.find(f => f.name === field)!.expr;
  if (body.kind === 'block') {
    // A result that names one of the block's locals (`t = { … }; t`, or an alias `tmp = r; tmp`)
    // projects through that local's expression. Locals are single-assignment and no later local
    // of the block can hide a name the expression reads, so it means the same as the block's result.
    let result = body.result;
    for (let i = 0; i < body.defs.length && result.kind === 'ref'; i++) {
      const name = result.name;
      const named = body.defs.find(d => d.name === name);
      if (!named) break;
      result = named.expr;
    }
    return { ...body, result: projectBody(result, field, nameSpan) };
  }
  return { kind: 'field', of: body, name: field, nameSpan, span: body.span };
}

/**
 * The fields of `name` that `e` reads, if it uses `name` only as `name.field`; undefined if it
 * uses it any other way (passed on, returned, or hidden by a local of the same name).
 */
function fieldsRead(e: Expr, name: string): ReadonlySet<string> | undefined {
  let byName = bodyFields.get(e);
  if (!byName) bodyFields.set(e, byName = new Map());
  if (byName.has(name)) return byName.get(name);
  const out = new Set<string>();
  const walk = (x: Expr): boolean => {
    if (x.kind === 'ref') return x.name !== name;
    if (x.kind === 'field' && x.of.kind === 'ref' && x.of.name === name) { out.add(x.name); return true; }
    if (x.kind === 'block' && x.defs.some(d => d.name === name)) return false;
    return children(x).every(walk);
  };
  const read = walk(e) ? out : undefined;
  byName.set(name, read);
  return read;
}
/**
 * What a function's body reads, worked out once per body: the names, and by parameter the fields. Every call asks for
 * each of its arguments, and a body can be long (#677). Expression nodes never change once built.
 */
const bodyNames = new WeakMap<Expr, ReadonlySet<string>>();
const bodyFields = new WeakMap<Expr, Map<string, ReadonlySet<string> | undefined>>();
function namesRead(body: Expr): ReadonlySet<string> {
  let names = bodyNames.get(body);
  if (!names) bodyNames.set(body, names = references(body));
  return names;
}

const NOWHERE: Span = { block: '', start: 0, end: 0, line: 1, column: 1 };
/** What the length analysis knows of document names while simplifying: proven constants and input ranges. */
function lengthWorld(known: ReadonlyMap<string, Fact>, names: Program['names']): World {
  return {
    input: name => { const f = known.get(name); return f?.range && f.value === undefined ? { range: f.range } : undefined; },
    // A missing number has no interval: unknown, like every value that can be missing.
    value: name => { const v = known.get(name)?.value; return v === NONE ? { kind: 'none', span: NOWHERE } : v; },
    array: () => undefined,
    arrayInput: name => (names.get(name)?.kind === 'array' ? {} : undefined),
  };
}

/** At most this many document arrays are simplified nested in one another; see simplifyArray. */
const MAX_PENDING_ARRAYS = 32;
/**
 * A document array reached by a visit already nested this deeply is put off too. Few arrays can be
 * that deep together: one array's expression nests up to the parser's limit (200 levels by default),
 * so 32 of them in progress would be thousands of levels, more than the stack holds.
 */
const MAX_VISIT_LEVELS = 256;
/** Puts off simplifying a document array nested too deeply in others still in progress. */
class Defer { constructor(readonly array: Expr) {} }
/**
 * Fold-time evaluation of a closed expression. An evaluation that overflows the stack before the
 * evaluator's nesting limit (a long chain of `scan` arrays) only leaves the expression unfolded:
 * preparing a document must never throw.
 */
function tryEvaluate(e: Expr, budget: Budget): ReturnType<typeof evaluateDisplay> | undefined {
  try { return evaluateDisplay(e, () => undefined, budget); }
  catch (error) { if (isStackOverflow(error)) return undefined; throw error; }
}

/** Block locals in scope: a proven value, or null for a live local. */
type Locals = ReadonlyMap<string, Scalar | null>;
function scalar(e: Expr): e is Extract<Expr, { kind: 'num' | 'str' | 'none' }> {
  return e.kind === 'num' || e.kind === 'str' || e.kind === 'none';
}
const scalarOf = (e: Extract<Expr, { kind: 'num' | 'str' | 'none' }>): Scalar => (e.kind === 'none' ? NONE : e.value);
/** The value of a finished evaluation; undefined for an error, which stays an expression. */
const settled = (r: ReturnType<typeof evaluateDisplay> | undefined): Scalar | undefined =>
  (r?.kind === 'none' ? NONE : r?.kind === 'value' || r?.kind === 'string' ? r.value : undefined);

function simplify(source: Expr, known: ReadonlyMap<string, Fact>, names: Program['names'], budget: Budget, prepared: Map<string, UserFunction> = new Map()): Simplified {
  const literal = (e: Expr, value: Scalar, steps = cost(e)): Expr => value === NONE ? { kind: 'none', span: e.span, steps }
    : typeof value === 'number' ? { kind: 'num', value, span: e.span, steps }
    : { kind: 'str', value, span: e.span, steps };
  // A declared size holds for every accepted input. Never infer it from the default,
  // a shadowing local, or a computed array whose evaluation might fail.
  const inputSize = (x: Expr, scope: Locals): Range | undefined => {
    if (x.kind !== 'call' || x.target || x.fn !== 'len' || x.args.length !== 1) return;
    const a = x.args[0]!;
    if (a.kind === 'arrayRef' || (a.kind === 'ref' && !scope.has(a.name))) return known.get(a.name)?.size;
  };
  let specialisations = 0;
  /** Document arrays being simplified, each reached from the one before (see simplifyArray). */
  let pending = 0;
  /** How deeply the visit in progress is nested, over all the arrays and function bodies it is in. */
  let level = 0;
  /**
   * A document array's expression, simplified once, in document scope (#376). An array reads the one
   * before it through a reference carrying that array's whole expression, so simplifying a long chain
   * of arrays nested one visit per array and overflowed the stack. Past MAX_PENDING_ARRAYS arrays in
   * progress, or MAX_VISIT_LEVELS levels of visit (a few arrays of deeply nested expressions overflow
   * as well), the innermost one is put off (Defer): the outermost call simplifies it first, on a fresh
   * stack, and then tries again the array it was simplifying, which now finds it done. Only arrays
   * that visit really reaches are simplified, so a branch it discards stays unvisited; the arrays
   * retried are visited again, which spends more of the budget only on chains that deep.
   */
  const simplifyArray = (array: Expr): Expr => {
    if (pending >= MAX_PENDING_ARRAYS || (pending > 0 && level >= MAX_VISIT_LEVELS)) throw new Defer(array);
    if (pending > 0) {
      pending++;
      try { const done = visit(array); arrayBodies.set(array, done); return done; }
      finally { pending--; }
    }
    const todo = [array];
    const base = level;
    while (todo.length) {
      const next = todo[todo.length - 1]!;
      if (arrayBodies.has(next)) { todo.pop(); continue; }
      pending = 1;
      try { arrayBodies.set(next, visit(next)); todo.pop(); }
      catch (error) { if (!(error instanceof Defer)) throw error; todo.push(error.array); level = base; }
      finally { pending = 0; }
    }
    return arrayBodies.get(array)!;
  };
  /** Document arrays simplified in this pass (#376), by their checked expression. */
  const arrayBodies = arraysSimplified(known);
  /** A function's body with constants folded and its live free names; parameters stay live. */
  const prepare = (fn: UserFunction): UserFunction => {
    if (ready.has(fn)) return fn;
    const done = prepared.get(fn.name);
    if (done) return done;
    const body = visit(fn.body, new Map(fn.params.map(p => [p, null])));
    const next = { ...fn, body, free: references(body, new Set(), new Set(fn.params)) };
    ready.add(next);
    prepared.set(fn.name, next);
    return next;
  };
  /**
   * Whether the prepared body reads parameter `i`. An argument it never reads is never evaluated
   * (call by need), so the call neither depends on it nor spends steps on it.
   */
  const reads = (fn: UserFunction, i: number): boolean => namesRead(fn.body).has(fn.params[i]!);
  /**
   * A copy of `fn` with the constant arguments put in for their parameters and folded (#275). The
   * body keeps its own scope: only the parameters are bound, never the caller's locals. The copy
   * still takes every argument, but never reads the constant ones, whose cost moves to the call.
   */
  const specialise = (e: Extract<Expr, { kind: 'call' }>, fn: UserFunction, args: Expr[]): Expr | undefined => {
    const constants = args.map(a => (scalar(a) ? scalarOf(a) : null));
    if (!constants.some(v => v !== null) || specialisations >= MAX_SPECIALISATIONS) return undefined;
    specialisations++;
    const body = visit(fn.body, new Map(fn.params.map((p, i) => [p, constants[i]!])));
    const live = fn.params.filter((_, i) => constants[i] === null);
    const copy: UserFunction = { ...fn, body, free: references(body, new Set(), new Set(live)) };
    ready.add(copy);
    const steps = (e.steps ?? 1) + args.reduce((n, a) => n + (scalar(a) ? cost(a) : 0), 0);
    return { ...e, args: args.map(a => (scalar(a) ? { ...a, steps: 0 } : a)), target: copy, steps };
  };
  /** Simplifies `e`; counts the nesting for simplifyArray (an abandoned visit leaves `level` to the one that catches it). */
  const visit = (e: Expr, scope: Locals = new Map()): Expr => {
    level++;
    const done = walk(e, scope);
    level--;
    return done;
  };
  const walk = (e: Expr, scope: Locals): Expr => {
    budget.step();
    if (scalar(e) || e.kind === 'skip') return e;
    if (e.kind === 'ref') {
      if (scope.has(e.name)) {
        const local = scope.get(e.name);
        return local === null || local === undefined ? e : literal(e, local, 1);
      }
      const value = known.get(e.name)?.value ?? (!names.has(e.name) ? constant(e.name) : undefined);
      return value === undefined ? e : literal(e, value);
    }
    let next: Expr;
    if (e.kind === 'block') {
      // Unneeded locals are never evaluated, so they are dropped. A needed local that folds
      // keeps its cost on the block, where evaluation would have spent it once.
      const needed = neededLocals(e);
      const inner = new Map(scope);
      const defs: typeof e.defs = [];
      let steps = e.steps ?? 1;
      for (const d of e.defs) {
        if (!needed.has(d.name)) { inner.set(d.name, null); continue; }
        const expr = visit(d.expr, inner);
        if (scalar(expr)) { steps += cost(expr); inner.set(d.name, scalarOf(expr)); }
        else { defs.push({ ...d, expr }); inner.set(d.name, null); }
      }
      const result = visit(e.result, inner);
      if (!defs.length) return { ...result, steps: (result.steps ?? 1) + steps };
      next = { ...e, defs, result, steps };
    } else if (e.kind === 'if') {
      // Only discard a leading, successfully constant condition. Later conditions
      // must retain their order relative to a dynamic (possibly failing) operand.
      const args = [...e.args];
      let steps = e.steps ?? 1;
      while (args.length > 1) {
        const condition = visit(args[0]!, scope);
        if (condition.kind !== 'num') break;
        steps += cost(condition);
        if (condition.value !== 0) {
          const branch = visit(args[1]!, scope);
          return { ...branch, steps: (branch.steps ?? 1) + steps };
        }
        args.splice(0, 2);
      }
      if (args.length === 1) {
        const branch = visit(args[0]!, scope);
        return { ...branch, steps: (branch.steps ?? 1) + steps };
      }
      next = { ...e, steps, args: args.map(a => visit(a, scope)) };
    } else if (e.kind === 'bin') {
      const left = visit(e.left, scope);
      if (left.kind === 'num' && ((e.op === 'and' && left.value === 0) || (e.op === 'or' && left.value !== 0)))
        return literal(e, e.op === 'or' ? 1 : 0, (e.steps ?? 1) + cost(left));
      const right = visit(e.right, scope);
      next = { ...e, left, right };
      // Two numbers: not a comparison of records after all, so it costs no field comparisons (#327).
      if (left.kind === 'num' && right.kind === 'num' && next.compareSteps !== undefined) { const { compareSteps: _, ...plain } = next; next = plain; }
      // Deliberately restrict interval proofs to a direct, total model input
      // (or a safe alias) versus a constant. No floating-point interval algebra.
      const interval = (x: Expr): Range | undefined => x.kind === 'num' ? { min: x.value, max: x.value }
        : x.kind === 'ref' && !scope.has(x.name) ? known.get(x.name)?.range : inputSize(x, scope);
      const a = interval(left), b = interval(right);
      if (a && b) {
        let value: boolean | undefined;
        switch (e.op) {
          case '>': if (a.min > b.max) value = true; else if (a.max <= b.min) value = false; break;
          case '>=': if (a.min >= b.max) value = true; else if (a.max < b.min) value = false; break;
          case '<': if (a.max < b.min) value = true; else if (a.min >= b.max) value = false; break;
          case '<=': if (a.max <= b.min) value = true; else if (a.min > b.max) value = false; break;
          case '==': if (a.max < b.min || a.min > b.max) value = false; else if (a.min === a.max && a.min === b.min && b.min === b.max) value = true; break;
          case '!=': if (a.max < b.min || a.min > b.max) value = true; else if (a.min === a.max && a.min === b.min && b.min === b.max) value = false; break;
        }
        if (value !== undefined) return literal(next, Number(value));
      }
    } else if (e.kind === 'coalesce') {
      // `a ?? b` (#547): a proven number never needs its fallback, and `none` is always the fallback. A left
      // side that is anything else stays: it may be missing, or fail, and only evaluation can tell.
      const left = visit(e.left, scope);
      if (left.kind === 'num') return literal(e, left.value, (e.steps ?? 1) + cost(left));
      const right = visit(e.right, scope);
      if (left.kind === 'none') return { ...right, steps: (right.steps ?? 1) + (e.steps ?? 1) + cost(left) };
      next = { ...e, left, right };
    } else if (e.kind === 'neg' || e.kind === 'not') next = { ...e, arg: visit(e.arg, scope) };
    else if (e.kind === 'call' && e.target) {
      const fn = prepare(e.target);
      const args = e.args.map((a, i): Expr => {
        if (!reads(fn, i)) return { kind: 'num', value: 0, span: a.span, steps: 0 };
        // A record literal argument whose parameter the body only reads fields of passes only those fields (#323).
        const read = a.kind === 'record' ? fieldsRead(fn.body, fn.params[i]!) : undefined;
        return visit(read && a.kind === 'record' ? { ...a, fields: a.fields.filter(f => read.has(f.name)) } : a, scope);
      });
      next = { ...e, args, target: fn };
      // A call whose function reads only constants and whose arguments are all constant folds below.
      // A call with free names, or whose cost isn't known yet (a comparison that may be of records, #327),
      // gets a copy of the function with its constant arguments put in.
      if (live(next) || !Number.isFinite(cost(next))) next = specialise(e, fn, args) ?? next;
    } else if (e.kind === 'call') {
      next = { ...e, args: e.args.map(a => visit(a, scope)) };
      // len(xs) of an array whose length is known and whose making can't fail is that number (CALC-NESTED
      // "Lengths"), even when its elements read inputs; a closed one folds below anyway.
      if (e.fn === 'len' && next.kind === 'call' && next.args.length === 1 && live(next)) {
        const size = inputSize(next, scope);
        if (size && size.min === size.max) return literal(next, size.min);
        const n = new LengthAnalysis(lengthWorld(known, names), { budget: 2_000, opaque: scope.keys() }).constantLength(next.args[0]!);
        if (n !== undefined) return literal(next, n);
      }
    }
    // A record value (#316) is never folded: only numbers and strings are.
    else if (e.kind === 'record') return { ...e, fields: e.fields.map(f => ({ ...f, expr: visit(f.expr, scope) })) };
    else if (e.kind === 'with') return { ...e, base: visit(e.base, scope), rec: visit(e.rec, scope) };
    // Arrays (#376) are never folded, only their parts. A closed aggregate of one folds below.
    else if (e.kind === 'array') return { ...e, items: e.items.map(item => visit(item, scope)) };
    // An element of an array (#406); a closed one folds below, like any other number.
    else if (e.kind === 'index') next = { ...e, of: visit(e.of, scope), index: visit(e.index, scope) };
    // A document array is simplified once, in document scope: the reader's locals never apply (#376).
    else if (e.kind === 'arrayRef') {
      if (!e.cell.expr) return e;
      return { ...e, cell: { expr: arrayBodies.get(e.cell.expr) ?? simplifyArray(e.cell.expr) } };
    }
    else if (e.kind === 'for') {
      const inner = new Map(scope).set(e.name, null);
      return { ...e, source: visit(e.source, scope), ...(e.filter ? { filter: visit(e.filter, inner) } : {}), body: visit(e.body, inner) } as Expr;
    }
    else if (e.kind === 'loop') {
      // Neither the state nor the element is known while simplifying (#451).
      const inner = new Map(scope).set(e.state, null).set(e.name, null);
      const loop: Expr = { ...e, init: visit(e.init, scope), over: visit(e.over, scope), body: visit(e.body, inner) };
      // A scan is an array, never folded (#376); a closed fold is a number, folded below like any other.
      if (e.mode === 'scan') return loop;
      next = loop;
    }
    else {
      const of = visit(e.of, scope);
      // A field of a record literal is that field's own expression; the other fields are never read.
      if (of.kind === 'record') {
        const chosen = of.fields.find(f => f.name === e.name)!.expr;
        return { ...chosen, steps: (chosen.steps ?? 1) + (e.steps ?? 1) + (of.steps ?? 1) };
      }
      // A field of a derived record (#323) is the right side's field if it has one, otherwise the base's.
      // The right side's fields are known from its literal or its inferred type (`names`).
      if (of.kind === 'with' && (of.rec.kind === 'record' || of.names)) {
        const own = of.rec.kind === 'record' ? of.rec.fields.find(f => f.name === e.name)?.expr
          : of.names!.includes(e.name) ? visit({ ...e, of: of.rec }, scope) : undefined;
        const chosen = own ?? visit({ ...e, of: of.base }, scope);
        return { ...chosen, steps: (chosen.steps ?? 1) + (e.steps ?? 1) + (of.steps ?? 1) };
      }
      next = { ...e, of };
      // A field of a call reads only that field: call a copy of the function that computes just
      // the field, so arguments only the other fields read are neither evaluated nor dependencies
      // (#316). A function that passes a parameter through (`fn pass(r) { r }`) reads the field of
      // that argument directly, so a constant field stays constant.
      if (of.kind === 'call' && of.target) {
        // The projection depends only on the function and the field, so every call of the same
        // prepared function shares it (#351): a 40-year recurrence projects once, not 40 times.
        let byField = projections.get(of.target);
        if (!byField) projections.set(of.target, byField = new Map());
        let body = byField.get(e.name);
        if (!body) byField.set(e.name, body = visit(projectBody(of.target.body, e.name, e.nameSpan), new Map(of.target.params.map(p => [p, null]))));
        const param = body.kind === 'field' && body.of.kind === 'ref' ? of.target.params.indexOf(body.of.name) : -1;
        if (body.kind === 'field' && param >= 0) {
          const inlined = visit({ ...body, of: of.args[param]! }, scope);
          return { ...inlined, steps: (inlined.steps ?? 1) + (of.steps ?? 1) + (e.steps ?? 1) };
        }
        const copy: UserFunction = { ...of.target, body, free: references(body, new Set(), new Set(of.target.params)) };
        ready.add(copy);
        const args = of.args.map((a, i): Expr => {
          if (!reads(copy, i)) return { kind: 'num', value: 0, span: a.span, steps: 0 };
          // A record literal argument whose parameter the copy only reads fields of passes only those fields.
          const read = a.kind === 'record' ? fieldsRead(body, copy.params[i]!) : undefined;
          return read && a.kind === 'record' ? { ...a, fields: a.fields.filter(f => read.has(f.name)) } : a;
        });
        next = { ...of, args, target: copy, steps: (of.steps ?? 1) + (e.steps ?? 1) };
        if (live(next)) next = specialise(next, copy, args) ?? next;
      }
    }
    // Fold only successful closed expressions using the language evaluator.
    // Errors remain expressions, retaining their original diagnostic spans.
    if (!live(next)) {
      const bound = cost(next);
      if (Number.isFinite(bound)) {
        const value = settled(tryEvaluate(next, budget));
        if (value !== undefined) return literal(next, value);
      } else {
        // A comparison of records in a function body has no static cost (#327): its shape comes
        // from the call. Closed, it is tried on a budget of its own and charged to the pass's
        // budget only if it succeeds, so one that is too big can't use up the budget of later
        // definitions. Every trial, failed or not, also spends a separate allowance for the whole
        // pass, so all trials together do at most that much work (#341 review). The folded
        // constant keeps the steps evaluation took (#336). A trial for input metadata, where the budget
        // is charged only the steps taken (#676), spends that allowance alone: one that now fits
        // must not leave the inputs after it with less than when it was too big.
        let allowance = trialAllowance.get(budget);
        if (allowance === undefined) trialAllowance.set(budget, allowance = budget.remaining());
        const limit = Math.min(budget.remaining(), allowance);
        if (limit > 0) {
          const trial = budget.trial(limit);
          const value = settled(tryEvaluate(next, trial));
          const steps = limit - trial.remaining();
          trialAllowance.set(budget, allowance - steps);
          if (value !== undefined) {
            if (!budget.metadata) budget.spend(steps);
            return literal(next, value, steps);
          }
        }
      }
    }
    return next;
  };
  const visited = visit(source);
  // A `for` names its own array `source`, the field the preparation below sets: give it an empty block to sit in.
  const simplified: Expr = visited.kind === 'for' ? { kind: 'block', defs: [], result: visited, span: visited.span, steps: 0 } : visited;
  // The original is a fallback for tight budgets or failed referenced names.
  // This preserves step-limit errors and dependency errors, even after a ref
  // to a compile-time constant has disappeared from the live dependency graph.
  // A call may fold away nesting the source would reach: keep the bound to check against the host's limit.
  const expr: Expr = { ...simplified, source, sourceCost: cost(source), guards: [...references(source)], ...(callsFunction(source) ? { sourceDepth: nesting(source, new Map()) } : {}) };
  return { expr, deps: references(simplified), ...(simplified.kind === 'num' ? { constant: simplified.value } : {}) };
}

/** A chain of field reads `call.a.b` on a call to a user function, as the fields of a record-valued definition are (#351). */
function fieldsOfCall(e: Expr): { call: Extract<Expr, { kind: 'call' }>; path: Extract<Expr, { kind: 'field' }>[] } | undefined {
  const path: Extract<Expr, { kind: 'field' }>[] = [];
  let x = e;
  while (x.kind === 'field') { path.unshift(x); x = x.of; }
  return x.kind === 'call' && x.target && path.length ? { call: x, path } : undefined;
}

/** Records what a definition proves for the definitions after it. Gives an expression simplified, or undefined when the budget ran out. */
function learn(def: Definition, known: Map<string, Fact>, names: Program['names'], budget: Budget, prepared: Map<string, UserFunction>): Simplified | undefined {
  if (def.kind === 'input') {
    known.set(def.name, def.range ? { range: def.range } : {});
    return undefined;
  }
  let next: Simplified;
  try { next = simplify(def.expr, known, names, budget, prepared); }
  catch (error) {
    if (budget.remaining() >= 0 && !isStackOverflow(error)) throw error;
    known.set(def.name, {});
    return undefined;
  }
  const alias = next.expr.kind === 'ref' ? known.get(next.expr.name)?.range : undefined;
  known.set(def.name, scalar(next.expr) ? { value: scalarOf(next.expr) } : alias ? { range: alias } : {});
  return next;
}

/**
 * The definitions read so far, prepared for the constants in input metadata (#673). `parse` calls the
 * function this gives with the growing list of definitions; each definition is prepared once, when an input
 * after it first needs it, and not again for every later input. That is safe because a definition reads only
 * names defined above it, so nothing added later changes what it proves. Stops when the budget runs out.
 */
export function growingProgram(names: Program['names'], budget: Budget): (definitions: readonly Definition[]) => Program {
  const definitions: Definition[] = [];
  const program: Program = { definitions, inputs: [], names, broken: new Map(), diagnostics: [] };
  const known = new Map<string, Fact>();
  const prepared = new Map<string, UserFunction>();
  facts.set(program, known);
  preparedFunctions.set(program, prepared);
  return source => {
    while (definitions.length < source.length && budget.remaining() >= 0) {
      const def = source[definitions.length]!;
      const next = learn(def, known, names, budget, prepared);
      definitions.push(next && def.kind === 'value' ? { ...def, expr: next.expr, deps: next.deps } : def);
    }
    return program;
  };
}

/** Bounded, conservative preparation; exhaustion leaves valid source expressions intact. */
export function simplifyProgram(program: Program, budget = new Budget(DEFAULT_LIMITS.maxSteps)): Program {
  const known = new Map<string, Fact>();
  for (const [name, { constraint }] of arrayInputDeclarations(program)) {
    if (constraint?.kind === 'array') known.set(name, { size: constraint.size });
  }
  const prepared = new Map<string, UserFunction>();
  // The fields of one record-valued definition read the same call (#351). Each field is
  // still simplified on its own, through a copy of the function reduced to that field, so a field
  // that folds stays a constant and each field keeps its own dependencies. A live field then
  // evaluates through one shared, simplified call instead: the evaluator runs it once per pass
  // and every field reads its record, so work the fields share is done once.
  // A call that a definition reads fields of directly is outside any block or function, so where
  // it is written decides it: the fields of `r = f(x)` or `{ a, b } = f(x)` read copies of one call.
  const callKey = (call: Extract<Expr, { kind: 'call' }>): string => `${call.span.block}:${call.span.start}:${call.span.end}:${call.fn}`;
  const readers = new Map<string, number>();
  for (const def of program.definitions) {
    const root = def.kind === 'value' ? fieldsOfCall(def.expr) : undefined;
    if (root) readers.set(callKey(root.call), (readers.get(callKey(root.call)) ?? 0) + 1);
  }
  // Fields of one call read one call node in their source too, so the fallbacks to the source (a
  // tight budget, a failed name) also run the call once per pass.
  const canonical = new Map<string, Extract<Expr, { kind: 'call' }>>();
  const sources = program.definitions.map(def => {
    const root = def.kind === 'value' ? fieldsOfCall(def.expr) : undefined;
    if (!root || def.kind !== 'value' || (readers.get(callKey(root.call)) ?? 0) < 2) return def;
    const call = canonical.get(callKey(root.call));
    if (!call) { canonical.set(callKey(root.call), root.call); return def; }
    let read: Expr = call;
    for (const f of root.path) read = { ...f, of: read };
    return { ...def, expr: read };
  });
  const source: Program = sources.some((d, i) => d !== program.definitions[i]) ? { ...program, definitions: sources } : program;
  const shared = new Map<string, Expr | null>();
  const sharedCall = (call: Extract<Expr, { kind: 'call' }>): Expr | null => {
    let s = shared.get(callKey(call));
    if (s !== undefined) return s;
    try {
      const { source: _s, sourceCost: _c, guards: _g, sourceDepth: _d, ...plain } = simplify(call, known, program.names, budget, prepared).expr;
      s = plain.kind === 'call' ? plain : null;
    } catch (error) {
      if (budget.remaining() >= 0 && !isStackOverflow(error)) throw error;
      s = null;
    }
    shared.set(callKey(call), s);
    return s;
  };
  const definitions = source.definitions.map(def => {
    const next = learn(def, known, program.names, budget, prepared);
    if (!next || def.kind === 'input') return def;
    const root = !scalar(next.expr) ? fieldsOfCall(def.expr) : undefined;
    const call = root && (readers.get(callKey(root.call)) ?? 0) > 1 ? sharedCall(root.call) : null;
    if (root && call) {
      let read: Expr = call;
      for (const f of root.path) read = { ...f, of: read };
      // simplify() always records the source, its cost and its guards; keep them, and the nesting bound if any.
      const { sourceDepth } = next.expr;
      const expr: Expr = { ...read, source: next.expr.source!, sourceCost: next.expr.sourceCost!, guards: next.expr.guards!, ...(sourceDepth !== undefined ? { sourceDepth } : {}) };
      return { ...def, expr, deps: next.deps };
    }
    return { ...def, expr: next.expr, deps: next.deps };
  });
  const result = { ...program, definitions, source };
  facts.set(result, known);
  preparedFunctions.set(result, prepared);
  return result;
}

export function simplifyExpression(program: Program, expr: Expr, budget = new Budget(DEFAULT_LIMITS.maxSteps)): Simplified {
  const known = facts.get(program) ?? new Map<string, Fact>();
  let prepared = preparedFunctions.get(program);
  if (!prepared) preparedFunctions.set(program, prepared = new Map());
  try { return simplify(expr, known, program.names, budget, prepared); }
  catch (error) {
    if (budget.remaining() >= 0 && !isStackOverflow(error)) throw error;
    return { expr, deps: references(expr) };
  }
}
