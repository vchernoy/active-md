import { charged, type Simplification } from './simplification.js';
import { literal, type Locals } from './simplify-facts.js';
import { foldClosed } from './simplify-fold.js';
import { provenComparison } from './simplify-proofs.js';
import { cost } from './static-cost.js';
import type { Expr, ExprOf } from './types.js';

export function simplifyUnary(e: ExprOf<'neg' | 'not'>, scope: Locals, { visit, budget }: Simplification): Expr {
  return foldClosed({ ...e, arg: visit(e.arg, scope) }, budget);
}

/**
 * `if`: only a leading, successfully constant condition is discarded. Later conditions
 * must retain their order relative to a dynamic (possibly failing) operand.
 */
export function simplifyIf(e: ExprOf<'if'>, scope: Locals, { visit, budget }: Simplification): Expr {
  const args = [...e.args];
  let steps = e.steps ?? 1;
  while (args.length > 1) {
    const condition = visit(args[0]!, scope);
    // The condition is not visited again: conditions nested in each other would double the visits at each level.
    if (condition.kind !== 'num') return foldClosed({ ...e, steps, args: [condition, ...args.slice(1).map(a => visit(a, scope))] }, budget);
    steps += cost(condition);
    if (condition.value !== 0) return charged(visit(args[1]!, scope), steps);
    args.splice(0, 2);
  }
  return charged(visit(args[0]!, scope), steps);
}

export function simplifyBinary(e: ExprOf<'bin'>, scope: Locals, { visit, known, budget }: Simplification): Expr {
  const left = visit(e.left, scope);
  if (left.kind === 'num' && ((e.op === 'and' && left.value === 0) || (e.op === 'or' && left.value !== 0)))
    return literal(e, e.op === 'or' ? 1 : 0, (e.steps ?? 1) + cost(left));
  const right = visit(e.right, scope);
  let next: ExprOf<'bin'> = { ...e, left, right };
  // Two numbers: not a comparison of records after all, so it costs no field comparisons (#327).
  if (left.kind === 'num' && right.kind === 'num' && next.compareSteps !== undefined) { const { compareSteps: _, ...plain } = next; next = plain; }
  const proven = provenComparison(e.op, left, right, known, scope);
  return proven === undefined ? foldClosed(next, budget) : literal(next, Number(proven));
}

/**
 * `a ?? b` (#547): a proven number never needs its fallback, and `none` is always the fallback. A left
 * side that is anything else stays: it may be missing, or fail, and only evaluation can tell.
 */
export function simplifyCoalesce(e: ExprOf<'coalesce'>, scope: Locals, { visit, budget }: Simplification): Expr {
  const left = visit(e.left, scope);
  if (left.kind === 'num') return literal(e, left.value, (e.steps ?? 1) + cost(left));
  const right = visit(e.right, scope);
  if (left.kind === 'none') return charged(right, (e.steps ?? 1) + cost(left));
  return foldClosed({ ...e, left, right }, budget);
}
