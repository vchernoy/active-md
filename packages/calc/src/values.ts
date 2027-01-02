/** The values that expressions have while a program is evaluated, and the checks that a value is of the kind needed. */
import { MAX_ARRAY_LENGTH } from './builtins.js';
import { failure, type EvalError } from './evaluation-error.js';
import type { Frame } from './frames.js';
import type { Expr } from './types.js';

/**
 * A missing number at run time (#547). A symbol, so it can't be taken for a number, and every test for a scalar
 * (`typeof v !== 'object'`) holds for it.
 */
export const NONE: unique symbol = Symbol('none');
/** A number, or a missing one. */
export type Maybe = number | typeof NONE;
export type Value = Maybe | string | RecordValue | ArrayValue;

/**
 * A field at run time (#316): evaluated where the record was written, on first read, then reused.
 * `failed`: the error a generated row's field gave when its row was completed (#365), so reading it again doesn't re-evaluate a chain of earlier rows.
 */
export type Cell = { expr: Expr; frame: Frame | undefined; value?: Value; failed?: EvalError };
/**
 * A record at run time (#316). Records exist only inside one evaluation; bindings expose scalar leaves.
 * `names`: every field, in written order (the base's first, then fields `with new` added); used by `==` (#327).
 * `has`: whether a derived record has the field, without reading the right side that gives it (#964).
 */
export type RecordValue = { cell(name: string): Cell | undefined; names(): string[]; has?(name: string): boolean };
/**
 * An array (#376), computed in full when it is made: numbers, strings, records (#507), whose fields stay
 * lazy as in any record, or arrays (CALC-NESTED milestone 4c).
 */
export type ArrayValue = { readonly items: readonly Value[] };

/**
 * What a `for` body gives for an element it leaves out (#396). The parser allows a skip only as the
 * body's result, so the value only ever reaches the loop, never an operator or a reader.
 */
export const SKIPPED: Value = Object.freeze({ items: [] });
export const isSkipped = (v: Value): boolean => typeof v === 'object' && v === SKIPPED;

/** `NONE` is the only symbol among values, and the type is quicker to compare: this is asked about every operand. */
export const isNone = (v: Value): v is typeof NONE => typeof v === 'symbol';

export const isArray = (v: Value): v is ArrayValue => typeof v === 'object' && 'items' in v;

/**
 * The type checker (#316) proves which values are numbers. Where a name with an error left a type
 * open, evaluation reaches that error first; this is defence in depth, so evaluation never throws.
 * So is a missing number where a number is needed (#547): analysis reports it first.
 */
export function num(v: Value, e: Expr): number {
  if (typeof v === 'number') return v;
  throw failure(isNone(v) ? 'this number is missing' : typeof v === 'string' ? 'this is a string, not a number' : isArray(v) ? 'this is an array; use sum(…), len(…), mean(…), min(…) or max(…)' : 'this is a record; use one of its fields', e.span);
}

/** Where a number may be missing (#547): arithmetic, a built-in's argument, the sides of `??`. */
export function maybe(v: Value, e: Expr): Maybe { return isNone(v) ? v : num(v, e); }

/** The elements of an array value; anything else is a bug in a hand-built tree, reported as an error. */
export function items(v: Value, e: Expr): readonly Value[] {
  if (isArray(v)) return v.items;
  throw failure('this is not an array', e.span);
}

/** The elements of an array of numbers: `sum`, `mean`, `all`, `any`, `min` and `max` read only these (#507). */
export function numbers(xs: readonly Value[], e: Expr): readonly number[] {
  for (const x of xs) {
    if (typeof x === 'number') continue;
    if (isNone(x)) throw failure('an element of this array is missing; leave the missing ones out first, such as for x in … do if not isNone(x) then x', e.span);
    throw failure(typeof x === 'string' ? 'this array holds strings, not numbers' : isArray(x) ? 'this array holds arrays, not numbers; reduce each one, such as for row in … do sum(row)' : 'this array holds records, not numbers; use a column, such as for r in … do r.field', e.span);
  }
  return xs as readonly number[];
}

/** A new array value, within the length limit. */
export function array(values: Value[], e: Expr): ArrayValue {
  if (values.length > MAX_ARRAY_LENGTH) throw failure(`the array would have ${values.length} elements (limit ${MAX_ARRAY_LENGTH})`, e.span);
  return { items: values };
}
