import { EVENT_PRESENT, type ActionEvent } from './action-event.js';
import { parseRowExpression } from './host-expressions.js';
import { missingIn } from './missing.js';
import type { Expr, Limits, Program } from './types.js';

/** A numeric precondition evaluated before an action. Zero returns the supplied plain text. */
export interface ApplyGuard {
  readonly require: string;
  readonly message: string;
}

/** The condition of a guard, which is a number that is never missing, or why it can't be used. */
export function guardCondition(program: Program, guard: ApplyGuard, event: ActionEvent, limits: Limits): Expr | string {
  if (guard.require.length > limits.maxSourceLength) return 'require expression is too long';
  if (!guard.require.trim() || !guard.message.trim()) return 'require and message must both be nonempty';
  const test = parseRowExpression(program, guard.require, { id: 'require', limits, scope: event });
  if (!test.expr) return 'require: ' + (test.diagnostics[0]?.message ?? 'expected a number');
  const unsure = missingIn(program, guard.require)?.expression(test.expr, { need: 'a condition needs a number', scope: EVENT_PRESENT }).diagnostics[0];
  return unsure ? 'require: ' + unsure.message : test.expr;
}
