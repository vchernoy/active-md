import { isArrayType, isRows, isShape, MAX_ARRAY_DEPTH } from './shapes.js';
import type { ArrayType, FieldType, Shape } from './types.js';

/** How types read in messages. */

/** The fields of a record: "a, b". */
export const fieldList = (shape: Shape): string => [...shape.keys()].join(', ');

/** An array type in a message: "an array of numbers", "an array of records { a }", "an array of arrays of numbers". */
export function arrayTypeName(t: ArrayType, depth = 0): string {
  if (depth > MAX_ARRAY_DEPTH) return 'an array of arrays';
  // It can be a written `[]`, or an array whose elements are all unknown because of an error elsewhere.
  return t === 'empty' ? 'an array' : `an array of ${elementsName(t, depth + 1)}`;
}
/** The elements of an array type in a message, plural: "numbers", "records { a }", "arrays of numbers". */
export function elementsName(t: ArrayType, depth = 0): string {
  if (t === 'strings') return 'strings';
  if (t === 'array') return 'numbers';
  if (t === 'empty') return 'anything';
  if (isRows(t)) return `records { ${fieldList(t.rows)} }`;
  return arrayTypeName(t.of, depth).replace(/^an? /, '').replace(/^array/, 'arrays');
}
/** A field type in a message: "a number", "a record { a }", "an array of numbers", "an array of records { a }". */
export function fieldTypeName(t: FieldType): string {
  if (t === 'number' || t === 'string') return `a ${t}`;
  if (isShape(t)) return `a record { ${fieldList(t)} }`;
  return arrayTypeName(t);
}
/** Which of the four kinds a type is. */
export const kindName = (t: FieldType): 'a number' | 'a string' | 'an array' | 'a record' =>
  (t === 'number' || t === 'string' ? `a ${t}` : isArrayType(t) ? 'an array' : 'a record');

/** "with different fields", or "of different types" when only a field's type differs (milestone 4b). */
export const differ = (a: Shape, b: Shape): string => (fieldList(a) === fieldList(b) ? 'of different types' : 'with different fields');
/** ": { a } and { b }" when the field lists differ, otherwise nothing. */
export const lists = (a: Shape, b: Shape): string => (fieldList(a) === fieldList(b) ? '' : `: { ${fieldList(a)} } and { ${fieldList(b)} }`);
