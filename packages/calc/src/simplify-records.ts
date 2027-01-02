import { live } from './free-names.js';
import { charged, type Simplification } from './simplification.js';
import type { Locals } from './simplify-facts.js';
import { foldClosed } from './simplify-fold.js';
import { neededArgument, unreadArgument, withBody } from './simplify-functions.js';
import type { Expr, ExprOf, UserFunction } from './types.js';

// A record value (#316) is never folded, only its parts: only numbers and strings are.
export function simplifyRecord(e: ExprOf<'record'>, scope: Locals, { visit }: Simplification): Expr {
  return { ...e, fields: e.fields.map(f => ({ ...f, expr: visit(f.expr, scope) })) };
}
export function simplifyWith(e: ExprOf<'with'>, scope: Locals, { visit }: Simplification): Expr {
  return { ...e, base: visit(e.base, scope), rec: visit(e.rec, scope) };
}

/** `of.name`: the field's own expression where the simplified `of` shows it, so the other fields are never read. */
export function simplifyField(e: ExprOf<'field'>, scope: Locals, cx: Simplification): Expr {
  const of = cx.visit(e.of, scope);
  const own = (e.steps ?? 1) + (of.steps ?? 1);
  if (of.kind === 'record') return charged(of.fields.find(f => f.name === e.name)!.expr, own);
  // A field of a derived record (#323) is the right side's field if it has one, otherwise the base's.
  // The right side's fields are known from its literal or its inferred type (`names`). One with `unknown` fields stays:
  // evaluation checks them.
  if (of.kind === 'with' && !of.unknown && (of.rec.kind === 'record' || of.names)) return charged(derivedField(e, of, scope, cx), own);
  if (of.kind === 'call' && of.target) return fieldOfCall(e, of, of.target, scope, cx);
  return foldClosed({ ...e, of }, cx.budget);
}

function derivedField(e: ExprOf<'field'>, of: ExprOf<'with'>, scope: Locals, { visit }: Simplification): Expr {
  const written = of.rec.kind === 'record' ? of.rec.fields.find(f => f.name === e.name)?.expr
    : of.names!.includes(e.name) ? visit({ ...e, of: of.rec }, scope) : undefined;
  return written ?? visit({ ...e, of: of.base }, scope);
}

/**
 * A field of a call reads only that field: call a copy of the function that computes just
 * the field, so arguments only the other fields read are neither evaluated nor dependencies
 * (#316). A function that passes a parameter through (`fn pass(r) { r }`) reads the field of
 * that argument directly, so a constant field stays constant.
 */
function fieldOfCall(e: ExprOf<'field'>, call: ExprOf<'call'>, fn: UserFunction, scope: Locals, { functions, visit, budget }: Simplification): Expr {
  const own = (call.steps ?? 1) + (e.steps ?? 1);
  const body = functions.projected(fn, e.name, e.nameSpan);
  const passed = body.kind === 'field' && body.of.kind === 'ref' ? fn.binders.indexOf(body.of.name) : -1;
  if (body.kind === 'field' && passed >= 0) return charged(visit({ ...body, of: call.args[passed]! }, scope), own);
  const target = withBody(fn, body);
  const args = call.args.map((a, i) => neededArgument(target, i, a) ?? unreadArgument(a));
  const next: ExprOf<'call'> = { ...call, args, target, steps: own };
  const specialised = live(next) ? functions.specialise(next, target, args) : undefined;
  return foldClosed(specialised ?? next, budget);
}
