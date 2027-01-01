import { constant } from './builtins.js';
import { neededLocals } from './free-names.js';
import { charged, type Simplification } from './simplification.js';
import { literal, scalar, scalarOf, type Locals } from './simplify-facts.js';
import { foldClosed } from './simplify-fold.js';
import { cost } from './static-cost.js';
import type { Expr, ExprOf } from './types.js';

/** A name: a local or a document name with a proven value becomes that value. */
export function simplifyRef(e: ExprOf<'ref'>, scope: Locals, { known, names }: Simplification): Expr {
  if (scope.has(e.name)) {
    const local = scope.get(e.name);
    return local === null || local === undefined ? e : literal(e, local, 1);
  }
  const value = known.get(e.name)?.value ?? (!names.has(e.name) ? constant(e.name) : undefined);
  return value === undefined ? e : literal(e, value);
}

/**
 * Unneeded locals are never evaluated, so they are dropped. A needed local that folds
 * keeps its cost on the block, where evaluation would have spent it once.
 */
export function simplifyBlock(e: ExprOf<'block'>, scope: Locals, { visit, budget }: Simplification): Expr {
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
  return defs.length ? foldClosed({ ...e, defs, result, steps }, budget) : charged(result, steps);
}
