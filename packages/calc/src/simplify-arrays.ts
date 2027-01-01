import type { Simplification } from './simplification.js';
import type { Locals } from './simplify-facts.js';
import { foldClosed } from './simplify-fold.js';
import type { Expr, ExprOf } from './types.js';

// An array is never folded, only its parts (#376); a closed aggregate or element of one folds, like any other value.

export function simplifyArray(e: ExprOf<'array'>, scope: Locals, { visit }: Simplification): Expr {
  return { ...e, items: e.items.map(item => visit(item, scope)) };
}

/** A document array is simplified once, in document scope: the reader's locals never apply (#376). */
export function simplifyArrayRef(e: ExprOf<'arrayRef'>, _: Locals, { array }: Simplification): Expr {
  return e.cell.expr ? { ...e, cell: { expr: array(e.cell.expr) } } : e;
}

/** An element of an array (#406). */
export function simplifyIndex(e: ExprOf<'index'>, scope: Locals, { visit, budget }: Simplification): Expr {
  return foldClosed({ ...e, of: visit(e.of, scope), index: visit(e.index, scope) }, budget);
}

/** The element isn't known while simplifying. */
export function simplifyFor(e: ExprOf<'for'>, scope: Locals, { visit }: Simplification): Expr {
  const inner = new Map(scope).set(e.name, null);
  return { ...e, source: visit(e.source, scope), ...(e.filter ? { filter: visit(e.filter, inner) } : {}), body: visit(e.body, inner) };
}

/** Neither the state nor the element is known while simplifying (#451). A scan is an array; a closed fold is a value like any other. */
export function simplifyLoop(e: ExprOf<'loop'>, scope: Locals, { visit, budget }: Simplification): Expr {
  const inner = new Map(scope).set(e.state, null).set(e.name, null);
  const loop = { ...e, init: visit(e.init, scope), over: visit(e.over, scope), body: visit(e.body, inner) };
  return e.mode === 'scan' ? loop : foldClosed(loop, budget);
}
