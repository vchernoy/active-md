import { MAX_ARRAY_LENGTH } from './builtins.js';
import { arrayHoldsRecords, isArrays, isArrayType, isRows, isShape } from './shapes.js';
import type { ArrayType, Shape } from './types.js';

/**
 * How big the values of a type are: the fields of a record, and the steps that comparing or copying one takes. Shapes
 * can share subshapes and describe exponentially many fields (#316), so each count is kept per shape.
 */

const leafCounts = new WeakMap<Shape, number>();
/** How many leaf fields a record has, nested ones included. */
export function leaves(shape: Shape): number {
  let n = leafCounts.get(shape);
  if (n === undefined) {
    n = 0;
    // An array field is one leaf (CALC-NESTED milestone 4b): its elements are counted by steps, not by shape.
    for (const t of shape.values()) n += isShape(t) ? leaves(t) : 1;
    leafCounts.set(shape, n);
  }
  return n;
}

const comparisonCounts = new WeakMap<Shape, number>();
/**
 * How many field comparisons `==` makes on records of this shape: one per field, nested fields
 * included, counting a shared sub-shape each time it is compared (#327). Infinity past a bound
 * or for string comparisons, whose byte cost depends on the runtime value.
 */
export function comparisons(shape: Shape): number {
  let n = comparisonCounts.get(shape);
  if (n === undefined) {
    n = 0;
    for (const t of shape.values()) n += 1 + (t === 'number' ? 0 : t === 'string' ? Infinity : isShape(t) ? comparisons(t) : arrayComparisons(t));
    if (n > Number.MAX_SAFE_INTEGER) n = Infinity;
    comparisonCounts.set(shape, n);
  }
  return n;
}
/**
 * At most how many steps `==` takes on an array field beyond the field's own step (milestone 4b):
 * one for the lengths, then one per element and its own comparisons, for the longest array.
 */
function arrayComparisons(t: ArrayType): number {
  const n = 1 + MAX_ARRAY_LENGTH * (1 + elementComparisons(t));
  return n > Number.MAX_SAFE_INTEGER ? Infinity : n;
}
/**
 * At most how many steps `==` takes on two elements of an array of type `t`, beyond each element's
 * own step. Arrays of arrays (milestone 4c) have no static bound worth charging, so they are
 * Infinity: a closed comparison of them is folded on a trial budget, as records in functions are (#327).
 */
export function elementComparisons(t: ArrayType): number {
  return isRows(t) ? comparisons(t.rows) : isArrays(t) || t === 'strings' ? Infinity : 0;
}

const copyCounts = new WeakMap<Shape, number>();
/**
 * How many steps copying a fold/scan state of this shape takes (#482): one per field, nested
 * records' fields included. An array field is one step: arrays are immutable, so it is shared,
 * never copied (CALC-NESTED milestone 4b).
 */
export function copies(shape: Shape): number {
  let n = copyCounts.get(shape);
  if (n === undefined) {
    n = 0;
    // An array field is shared; one that holds records has them materialized, at a cost known only at run time (#529 review).
    for (const t of shape.values()) n += 1 + (isShape(t) ? copies(t) : isArrayType(t) && arrayHoldsRecords(t) ? Infinity : 0);
    if (n > Number.MAX_SAFE_INTEGER) n = Infinity;
    copyCounts.set(shape, n);
  }
  return n;
}
