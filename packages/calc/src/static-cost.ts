import { byArray } from './array-chain.js';
import { arrayFunction, MAX_ARRAY_LENGTH, readsNoArray } from './builtins.js';
import { children } from './expr-children.js';
import { textCost } from './text.js';
import { MAX_STRING_BYTES, type Expr, type ExprOf, type UserFunction } from './types.js';

const arrayCosts = new WeakMap<Expr, number>();
const bodyCosts = new WeakMap<UserFunction, number>();

/**
 * An upper bound on evaluation steps, as for `if` and blocks. A call adds its function's body once
 * per call (arguments are evaluated at most once); there is no recursion, so this ends (#275).
 */
export function cost(e: Expr): number {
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
    // The fields that evaluation checks (#964), if their number is known.
    + (e.kind === 'with' && e.unknown ? e.names?.length ?? Infinity : 0)
    + arrayCost(e);
}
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
function arrayCompareCost(e: ExprOf<'bin'>): number {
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
