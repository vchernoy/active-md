import { live } from './free-names.js';
import type { Simplification } from './simplification.js';
import { literal, type Locals } from './simplify-facts.js';
import { foldClosed } from './simplify-fold.js';
import { neededArgument, unreadArgument } from './simplify-functions.js';
import { provenLength } from './simplify-proofs.js';
import { cost } from './static-cost.js';
import type { Expr, ExprOf } from './types.js';

export function simplifyCall(e: ExprOf<'call'>, scope: Locals, { known, names, budget, functions, visit }: Simplification): Expr {
  if (!e.target) {
    const next: ExprOf<'call'> = { ...e, args: e.args.map(a => visit(a, scope)) };
    // A closed length folds like any other call.
    const length = e.fn === 'len' && next.args.length === 1 && live(next) ? provenLength(next, known, names, scope) : undefined;
    return length === undefined ? foldClosed(next, budget) : literal(next, length);
  }
  const target = functions.prepare(e.target);
  const args = e.args.map((a, i) => {
    const needed = neededArgument(target, i, a);
    return needed ? visit(needed, scope) : unreadArgument(a);
  });
  const next: ExprOf<'call'> = { ...e, args, target };
  // A call whose function reads only constants and whose arguments are all constant folds here.
  // A call with free names, or whose cost isn't known yet (a comparison that may be of records, #327),
  // gets a copy of the function with its constant arguments put in.
  const specialised = live(next) || !Number.isFinite(cost(next)) ? functions.specialise(e, target, args) : undefined;
  return foldClosed(specialised ?? next, budget);
}
