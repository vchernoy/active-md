/** Arrays (#376): written as a list, made by `for`, and read by index. */
import { failure } from './evaluation-error.js';
import type { Evaluation } from './evaluation.js';
import { valueFrame, type Frame } from './frames.js';
import type { Expr, ExprOf } from './types.js';
import { array, isSkipped, items, num, type Value } from './values.js';

export function evalArray(expr: ExprOf<'array'>, cx: Evaluation, frame: Frame | undefined): Value {
  // Elements are numbers or records (#507); a record's fields stay lazy.
  cx.budget.step(expr.items.length);
  const out: Value[] = [];
  for (const item of expr.items) out.push(cx.evaluate(item, frame));
  return array(out, expr);
}

export function evalIndex(expr: ExprOf<'index'>, cx: Evaluation, frame: Frame | undefined): Value {
  // Indexes run from 0 (#406); anything else is an error value at the index.
  const list = items(cx.evaluate(expr.of, frame), expr.of);
  const i = num(cx.evaluate(expr.index, frame), expr.index);
  if (!Number.isInteger(i)) throw failure(`an index must be a whole number, got ${i}`, expr.index.span);
  if (i < 0 || i >= list.length)
    throw failure(list.length ? `index ${i} is outside the array: it has ${list.length} element${list.length === 1 ? '' : 's'}, indexes 0 to ${list.length - 1}` : `index ${i} is outside the array: it is empty`, expr.index.span);
  return list[i]!;
}

export function evalFor(expr: ExprOf<'for'>, cx: Evaluation, frame: Frame | undefined): Value {
  // Each element binds the name in a frame of its own; the filter and the body see it (#376).
  const source = items(cx.evaluate(expr.source, frame), expr.source);
  const out: Value[] = [];
  const defs = new Map<string, Expr>([[expr.name, expr.source]]);
  for (const item of source) {
    cx.budget.step();
    const each = valueFrame(defs, new Map([[expr.name, item]]), frame);
    if (expr.filter && num(cx.evaluate(expr.filter, each), expr.filter) === 0) continue;
    const v = cx.evaluate(expr.body, each);
    // An element is a number, a record (#507) or an array (CALC-NESTED milestone 4c).
    if (!isSkipped(v)) out.push(v);
  }
  return array(out, expr);
}
