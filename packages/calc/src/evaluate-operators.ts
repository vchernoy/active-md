/** Operators that read more than two numbers: conditions, which evaluate only the side they take, and comparisons of any values. */
import { binary } from './arithmetic.js';
import { equal } from './equal-values.js';
import type { Evaluation } from './evaluation.js';
import type { Frame } from './frames.js';
import type { ExprOf } from './types.js';
import { isNone, items, maybe, num, type Value } from './values.js';

/** `a ?? b` (#547): only a missing left side needs the right one. An error in the left side stays an error. */
export function evalCoalesce(expr: ExprOf<'coalesce'>, cx: Evaluation, frame: Frame | undefined): Value {
  const left = maybe(cx.evaluate(expr.left, frame), expr.left);
  return isNone(left) ? maybe(cx.evaluate(expr.right, frame), expr.right) : left;
}

export function evalIf(expr: ExprOf<'if'>, cx: Evaluation, frame: Frame | undefined): Value {
  for (let i = 0; i < expr.args.length - 1; i += 2) {
    if (num(cx.evaluate(expr.args[i]!, frame), expr.args[i]!) !== 0) return cx.evaluate(expr.args[i + 1]!, frame);
  }
  return cx.evaluate(expr.args[expr.args.length - 1]!, frame);
}

/** `==`, `!=` and `in`, which also take strings, records and arrays. */
export function compare(expr: ExprOf<'bin'>, cx: Evaluation, frame: Frame | undefined): number {
  // Records compare structurally (#327); the type checker makes both sides the same type.
  if (expr.op === '==' || expr.op === '!=') {
    const l = cx.evaluate(expr.left, frame), r = cx.evaluate(expr.right, frame);
    if (typeof l === 'number' && typeof r === 'number') return binary(expr, l, r);
    const same = equal(l, r, expr, cx);
    return Number(expr.op === '==' ? same : !same);
  }
  // Membership (#423) is `==` against each element in turn, through the same comparison: the
  // left side first, then the array; each element compared costs a step, and the first match
  // ends it. An error in the left side, the array, or an element compared before a match is the result.
  const l = cx.evaluate(expr.left, frame);
  for (const x of items(cx.evaluate(expr.right, frame), expr.right)) {
    cx.budget.step();
    if (typeof l === 'number' && typeof x === 'number' ? l === x : equal(l, x, expr, cx)) return 1;
  }
  return 0;
}
