import { dependsOnError, EvalError, readName } from './evaluation-error.js';
import type { Evaluation } from './evaluation.js';
import type { PassValues } from './pass-values.js';
import type { Expr, ExprOf } from './types.js';
import type { Value } from './values.js';

/**
 * A document array, read by its name (#376): evaluated once in a pass, or taken from the session's store (#481).
 * It is evaluated in document scope, never in the frame of the code reading it.
 */
export function evalArrayRef(expr: ExprOf<'arrayRef'>, cx: Evaluation): Value {
  if (!expr.cell.expr) throw dependsOnError(readName(expr), expr.span);
  const { pass } = cx.budget;
  if (pass.failedArrays) return metadataArray(expr.name, expr.cell.expr, cx, pass.failedArrays);
  const done = pass.arrays.get(expr.name);
  if (done !== undefined) {
    pass.reuse?.again(expr.name);
    return done;
  }
  const stored = pass.reuse?.take(expr.name, cx.budget, expr.cell.expr);
  if (stored !== undefined) return pass.array(expr.name, stored);
  const build = pass.reuse?.start(expr.name, cx.budget, expr.cell.expr);
  let value: Value;
  try {
    value = cx.evaluate(expr.cell.expr);
  } catch (error) {
    if (build) pass.reuse!.fail(build, cx.budget);
    throw error;
  }
  if (build) pass.reuse!.finish(build, value, cx.budget);
  return pass.array(expr.name, value);
}

/**
 * A document array read by input metadata: evaluated once, also when it fails (see `PassValues.failedArrays`). An array's
 * names are constants here, so it fails the same way each time, with two exceptions. One that nests too deeply may
 * fit where it is read at a lower nesting. It may also fit once an array on the way to the failure has a value,
 * which is then read at once; only such an array has both an earlier error and a value.
 */
function metadataArray(name: string, expr: Expr, cx: Evaluation, failed: NonNullable<PassValues['failedArrays']>): Value {
  const { pass } = cx.budget;
  const done = pass.arrays.get(name);
  if (done !== undefined) return done;
  const before = failed.get(name), depth = cx.budget.nesting();
  if (before && depth >= before.depth) throw before.error;
  let value: Value;
  try { value = cx.evaluate(expr); }
  catch (error) {
    // With a used-up budget nothing more is evaluated, so its error can be kept too.
    if (error instanceof EvalError) failed.set(name, { error, depth });
    throw error;
  }
  // The other failures may have been on the way to this one.
  if (before) failed.clear();
  return pass.array(name, value);
}
