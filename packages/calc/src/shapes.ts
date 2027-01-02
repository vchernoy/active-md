import type { ArraysOf, ArrayType, FieldType, RowsOf, Shape } from './types.js';

/** The types of values as records see them: which kind a type is, what is inside it, and which fields of a record are unknown. */

/**
 * What an expression is, as far as records go. `unknown` is a name with an error or not defined yet;
 * other checks report it. `array` holds numbers; `strings` holds strings; `RowsOf` holds records (#507). `empty` retains
 * []'s unconstrained element type, not the current length of a typed array (#512).
 */
export type Type = FieldType | 'unknown';
export const isShape = (t: Type): t is Shape => t instanceof Map;
export const isRows = (t: Type | undefined): t is RowsOf => typeof t === 'object' && !(t instanceof Map) && 'rows' in t;
/** An array of arrays (CALC-NESTED milestone 4c). */
export const isArrays = (t: Type | undefined): t is ArraysOf => typeof t === 'object' && !(t instanceof Map) && 'of' in t;
/** Any array type: of numbers, records or arrays, or `[]`'s open one. */
export const isArrayType = (t: Type | undefined): t is ArrayType => t === 'array' || t === 'strings' || t === 'empty' || isRows(t) || isArrays(t);

/** At most this many levels of arrays in one array type, as for records (MAX_TYPE_DEPTH in infer-types.ts). */
export const MAX_ARRAY_DEPTH = 64;
/** How many array levels a type nests (`[[1]]` is 2); bounded by MAX_TYPE_DEPTH. */
export function arrayDepth(t: ArrayType): number {
  let n = 1;
  for (let u: ArrayType = t; isArrays(u); u = u.of) n++;
  return n;
}
/** The type of an array's elements: a number, a record shape, an array type, or open (`[]`). */
export const elementType = (t: ArrayType): Type => (isRows(t) ? t.rows : isArrays(t) ? t.of : t === 'empty' ? 'unknown' : t === 'strings' ? 'string' : 'number');
/** Whether an array type holds records, at any level. */
export function arrayHoldsRecords(t: ArrayType, depth = 0): boolean {
  return depth <= MAX_ARRAY_DEPTH && (isRows(t) || (isArrays(t) && arrayHoldsRecords(t.of, depth + 1)));
}

/** Fields whose type is unknown because their expression reads a name with an error: reading them reports nothing more. */
const unknownFields = new WeakMap<Shape, Set<string>>();
/** Mark a field whose type is unknown because of an error elsewhere (#316: a function result). */
export function isUnknown(shape: Shape, field: string): boolean { return !!unknownFields.get(shape)?.has(field); }
export function markUnknown(shape: Shape, field: string): void {
  if (!unknownFields.has(shape)) unknownFields.set(shape, new Set());
  unknownFields.get(shape)!.add(field);
}
/** Mark the fields in `to` that are unknown in `from`, or only the `wanted` ones. */
export function copyUnknown(from: Shape, to: Shape, wanted: (field: string) => boolean = () => true): void {
  for (const field of unknownFields.get(from) ?? []) if (wanted(field)) markUnknown(to, field);
}
/** Whether a type has an unknown field anywhere inside. Shapes can share subshapes, so each is looked at once. */
export function holdsUnknown(type: Type): boolean {
  const seen = new Set<Type>(), stack = [type];
  while (stack.length) {
    const t = stack.pop()!;
    if (seen.has(t)) continue;
    seen.add(t);
    if (isRows(t)) stack.push(t.rows);
    else if (isArrays(t)) stack.push(t.of);
    else if (isShape(t)) {
      if (unknownFields.has(t)) return true;
      stack.push(...t.values());
    }
  }
  return false;
}
