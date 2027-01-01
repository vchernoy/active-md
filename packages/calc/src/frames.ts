/** The names that an expression sees at run time besides the document's, and the function that an error in one of them belongs to. */
import { EvalError } from './evaluation-error.js';
import { calleeName } from './internal-names.js';
import type { Expr, ExprOf, Span, UserFunction } from './types.js';
import type { Value } from './values.js';

/**
 * A block's locals during evaluation: computed when first needed, then reused (#217 D2).
 * A call frame (#275) holds a function's parameters. It has no parent, so a body never sees the
 * caller's locals, and each argument is evaluated in the caller's frame on first use (call by need).
 */
export type Frame = { defs: ReadonlyMap<string, Expr>; values: Map<string, Value>; parent?: Frame; call?: { caller: Frame | undefined; fn: UserFunction; expr: ExprOf<'call'> } };

/** A frame inside `parent` for names that have their values already: those of a loop, for one element. `defs`: where each name was given. */
export const valueFrame = (defs: ReadonlyMap<string, Expr>, values: Map<string, Value>, parent: Frame | undefined): Frame => ({ defs, values, ...(parent ? { parent } : {}) });

/**
 * A node's names and their expressions, listed once: entering a block, calling a function or making a record is one
 * step, however many names it has (#661).
 */
const namesOf = new WeakMap<Expr, ReadonlyMap<string, Expr>>();
export function named(expr: Expr, list: () => Iterable<readonly [string, Expr]>): ReadonlyMap<string, Expr> {
  let names = namesOf.get(expr);
  if (!names) namesOf.set(expr, names = new Map(list()));
  return names;
}

/** An error in code written in `frame`, evaluated later (a lazy field or side): it names the frame's function, as inside the call. */
export function inFrame(e: unknown, frame: Frame | undefined): unknown {
  let f = frame;
  while (f && !f.call) f = f.parent;
  return f?.call ? inFunction(e, f.call.fn, f.call.expr) : e;
}

/**
 * An error inside a function's body says which call reached it: the call's line when it is in a
 * calc block, its module when that is a host's (#783), otherwise (a binding, shown where the call is)
 * only the function (#286). Errors in the arguments are the caller's own. The innermost function
 * names it, once.
 */
export function inFunction(e: unknown, fn: UserFunction, expr: ExprOf<'call'>): unknown {
  if (e instanceof EvalError && !e.inFunction && within(e.result.span, fn.span))
    return new EvalError({ ...e.result, message: `${e.result.message} (in ${calleeName(expr)}${expr.site === undefined ? '' : typeof expr.site === 'string' ? `, called in module ${expr.site}` : `, called on line ${expr.site}`})` }, true);
  return e;
}

const within = (span: Span | undefined, outer: Span): boolean =>
  !!span && span.block === outer.block && span.start >= outer.start && span.end <= outer.end;
