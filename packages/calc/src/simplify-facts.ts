import { cost } from './static-cost.js';
import type { Expr, ExprOf, Range } from './types.js';

/** What the simplifier knows of names and values. */

/** A missing number (#547) among proven values: a constant like any other. */
export const NONE: unique symbol = Symbol('none');
export type Scalar = number | string | typeof NONE;
/** What is proven of a document name: its value, or the range of a number, or the sizes of an array. */
export type Fact = { value?: Scalar; range?: Range; size?: Range };
export type Facts = ReadonlyMap<string, Fact>;
/** Block locals in scope: a proven value, or null for a live local. */
export type Locals = ReadonlyMap<string, Scalar | null>;

type Literal = ExprOf<'num' | 'str' | 'none'>;
export function scalar(e: Expr): e is Literal {
  return e.kind === 'num' || e.kind === 'str' || e.kind === 'none';
}
export const scalarOf = (e: Literal): Scalar => (e.kind === 'none' ? NONE : e.value);
/** The literal that stands for `e`, whose evaluation would take `steps`. */
export const literal = (e: Expr, value: Scalar, steps = cost(e)): Literal => value === NONE ? { kind: 'none', span: e.span, steps }
  : typeof value === 'number' ? { kind: 'num', value, span: e.span, steps }
  : { kind: 'str', value, span: e.span, steps };
