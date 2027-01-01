import type { Budget } from './budget.js';
import { evaluateDisplay } from './evaluate-expression.js';
import { isStackOverflow } from './evaluation-error.js';
import { live } from './free-names.js';
import { literal, NONE, type Scalar } from './simplify-facts.js';
import { cost } from './static-cost.js';
import type { Expr } from './types.js';

/**
 * Steps left for trying to fold closed expressions with no static cost (#336), per preparation
 * budget: at most what that budget had when the first trial ran, failed trials included.
 */
const trialAllowance = new WeakMap<Budget, number>();

/**
 * `e` as a constant, if it reads no live name and the language evaluator gives it a value. An error stays an
 * expression, which keeps its original diagnostic spans.
 */
export function foldClosed(e: Expr, budget: Budget): Expr {
  if (live(e)) return e;
  if (!Number.isFinite(cost(e))) return foldOnTrial(e, budget);
  const value = evaluated(e, budget);
  return value === undefined ? e : literal(e, value);
}

/**
 * A comparison of records in a function body has no static cost (#327): its shape comes
 * from the call. Closed, it is tried on a budget of its own and charged to the pass's
 * budget only if it succeeds, so one that is too big can't use up the budget of later
 * definitions. Every trial, failed or not, also spends a separate allowance for the whole
 * pass, so all trials together do at most that much work (#341 review). The folded
 * constant keeps the steps evaluation took (#336). A trial for input metadata, where the budget
 * is charged only the steps taken (#676), spends that allowance alone: one that now fits
 * must not leave the inputs after it with less than when it was too big.
 */
function foldOnTrial(e: Expr, budget: Budget): Expr {
  let allowance = trialAllowance.get(budget);
  if (allowance === undefined) trialAllowance.set(budget, allowance = budget.remaining());
  const limit = Math.min(budget.remaining(), allowance);
  if (limit <= 0) return e;
  const trial = budget.trial(limit);
  const value = evaluated(e, trial);
  const steps = limit - trial.remaining();
  trialAllowance.set(budget, allowance - steps);
  if (value === undefined) return e;
  if (!budget.metadata) budget.spend(steps);
  return literal(e, value, steps);
}

/**
 * The value of a closed expression; undefined for an error. An evaluation that overflows the stack before the
 * evaluator's nesting limit (a long chain of `scan` arrays) only leaves the expression unfolded:
 * preparing a document must never throw.
 */
function evaluated(e: Expr, budget: Budget): Scalar | undefined {
  try {
    const r = evaluateDisplay(e, () => undefined, budget);
    return r.kind === 'none' ? NONE : r.kind === 'error' ? undefined : r.value;
  } catch (error) {
    if (isStackOverflow(error)) return undefined;
    throw error;
  }
}
