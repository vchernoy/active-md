import { failure } from './evaluation-error.js';
import type { Evaluation } from './evaluation.js';
import { inFunction, named, type Frame } from './frames.js';
import { calleeName } from './internal-names.js';
import type { ExprOf, UserFunction } from './types.js';
import type { Value } from './values.js';

/** Call a user function (#275): bind the parameters lazily and evaluate the body in its own scope. */
export function evalCall(expr: ExprOf<'call'>, fn: UserFunction, cx: Evaluation, caller: Frame | undefined): Value {
  // parse() checks arity; a mismatch here is a bug in a hand-built tree, never silent.
  if (expr.args.length !== fn.binders.length) throw failure(`${calleeName(expr)} takes ${fn.binders.length} argument${fn.binders.length === 1 ? '' : 's'}, got ${expr.args.length}`, expr.span);
  const defs = named(expr, () => fn.binders.map((p, i) => [p, expr.args[i]!] as const));
  try {
    return cx.evaluate(fn.body, { defs, values: new Map(), call: { caller, fn, expr } });
  } catch (e) {
    throw inFunction(e, fn, expr);
  }
}
