import { authored } from './internal-names.js';
import { elementType, isArrays, isArrayType, isRows, isShape, type Type } from './shapes.js';
import { arrayTypeName, fieldList } from './type-names.js';
import type { ArrayCell, ArrayType, Expr, LocalDefinition, Shape, Span } from './types.js';

/** What an expression is once its records are resolved: its type, with the expression that computes it. */

/** A record-valued expression, kept apart until a field is read. */
export type Form =
  | { k: 'lit'; fields: ReadonlyMap<string, Resolved> }
  /**
   * A record-valued name; its scalar fields are the names `name.field…`. `arrays`: for a document
   * record, the cells of document arrays, so an array field (`b.rates`, milestone 4b) is read as
   * that document array; a block local's array field is a local. `shape`: its own, as the names are: the shape of a
   * larger record that it is a part of may know more of a field that is unknown here.
   */
  | { k: 'ref'; name: string; shape: Shape; arrays?: (name: string) => ArrayCell | undefined }
  | { k: 'if'; conds: Expr[]; values: Form[] }
  | { k: 'block'; defs: LocalDefinition[]; result: Form }
  /** A record value computed at run time, such as a call to a function that returns one (#316). */
  | { k: 'expr'; expr: Expr };

export type Resolved =
  | { t: 'number' | 'string' | 'unknown'; expr: Expr }
  /** An array of numbers (#376), of records of shape `rows` (#507), or of arrays of type `of` (milestone 4c). */
  /** `open`: see `openArray`. */
  | { t: 'array'; expr: Expr; rows?: Shape; empty?: true; of?: ArrayType; strings?: true; open?: true }
  | { t: 'record'; shape: Shape; form: Form; span: Span; label?: string };
export type ResolvedRecord = Extract<Resolved, { t: 'record' }>;
export type ResolvedArray = Extract<Resolved, { t: 'array' }>;

/** Resolves an expression inside the one being resolved. */
export type Resolve = (e: Expr) => Resolved;

/** An array type's element information, for a resolved array (milestones 4b, 4c). */
export const arrayExtras = (t: ArrayType): { rows?: Shape; empty?: true; of?: ArrayType; strings?: true } =>
  (isRows(t) ? { rows: t.rows } : isArrays(t) ? { of: t.of } : t === 'strings' ? { strings: true } : t === 'empty' ? { empty: true } : {});
/** A resolved array of type `t`. */
export const toArray = (expr: Expr, t: ArrayType): ResolvedArray => ({ t: 'array', expr, ...arrayExtras(t) });
/** A resolved array whose elements have type `element`. */
export const arrayOf = (expr: Expr, element: Type): ResolvedArray =>
  toArray(expr, isShape(element) ? { rows: element } : isArrayType(element) ? { of: element } : element === 'string' ? 'strings' : 'array');

/** An array whose elements are all unknown because of an error: like `[]` it fits any array, and it isn't empty. */
export const openArray = (expr: Expr): ResolvedArray => ({ t: 'array', expr, empty: true, open: true });
/** Unconstrained [] values, including bindings and generic results (#512). */
export const isEmptyArray = (r: ResolvedArray): boolean => !!r.empty || (!r.rows && !r.of && r.expr.kind === 'array' && !r.expr.items.length);
/** An array's type for scopes and document names (#507, milestone 4c). */
export const arrayType = (r: ResolvedArray): ArrayType =>
  (r.strings ? 'strings' : r.rows ? { rows: r.rows } : r.of ? { of: r.of } : isEmptyArray(r) ? 'empty' : 'array');
/** The type of any resolved value. */
export const typeOf = (r: Resolved): Type => (r.t === 'record' ? r.shape : r.t === 'array' ? arrayType(r) : r.t);

/** A value of type `t` read at run time by `expr`: a number, a record or an array (milestone 4c). */
export function ofType(t: Type, expr: Expr, span: Span = expr.span): Resolved {
  if (isShape(t)) return { t: 'record', shape: t, form: { k: 'expr', expr }, span };
  if (isArrayType(t)) return toArray(expr, t);
  return { t, expr };
}
/** An element of an array: a number, or a run-time record of the array's element shape (#507). `at`: the expression that reads it. */
export const elementOf = (array: ResolvedArray, at: Expr = array.expr): Resolved => ofType(elementType(arrayType(array)), at);

/** The number that stands for an expression with an error. */
export const placeholder = (span: Span): Expr => ({ kind: 'num', value: 0, span });
/** A value whose error is already reported: its readers say nothing more. */
export const unresolved = (span: Span): Resolved => ({ t: 'unknown', expr: placeholder(span) });
/** A record's name for messages; a hidden local (#357) has none, so messages say "the record". */
export function labelOf(name: string): { label?: string } {
  const label = authored(name);
  return label === undefined ? {} : { label };
}

/** A value in a message: "a number", "a record { a, b }", "an array"; `plural` for an array's elements. */
export function typeName(r: Resolved, plural = false): string {
  if (r.t === 'string') return plural ? 'strings' : 'a string';
  if (r.t === 'array' && r.strings) return plural ? 'arrays of strings' : 'an array of strings';
  if (r.t === 'record') return `${plural ? 'records' : 'a record'} { ${fieldList(r.shape)} }`;
  if (r.t === 'array') {
    if (r.of) { const name = arrayTypeName({ of: r.of }); return plural ? name.replace(/^an array/, 'arrays') : name; }
    return r.rows ? `${plural ? 'arrays' : 'an array'} of records { ${fieldList(r.rows)} }` : plural ? 'arrays' : 'an array';
  }
  return plural ? 'numbers' : 'a number';
}
/** `none` where a string, a record or an array is expected (#547): only a number can be missing. */
export const onlyNumbers = (other: string): string => `none stands for a missing number, so it can't take the place of ${other}`;
