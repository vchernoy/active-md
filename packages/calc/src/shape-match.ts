import { copyUnknown, holdsUnknown, isArrays, isArrayType, isRows, isShape, isUnknown, MAX_ARRAY_DEPTH } from './shapes.js';
import { elementsName, fieldList, fieldTypeName, kindName } from './type-names.js';
import type { ArrayType, FieldType, Shape } from './types.js';

/**
 * Whether two types can stand for one value, and the type they then share. Two things are open, fit any type and take the
 * other side's: the elements of `[]`, and a field that is unknown because of an error elsewhere.
 */

/**
 * Why two shapes differ, or undefined. Shapes from function results can share subshapes and
 * describe exponentially many fields (#316), so each pair of subshapes is compared once.
 */
export function sameShape(a: Shape, b: Shape, seen = new Map<Shape, Set<Shape>>()): string | undefined {
  if (a === b || seen.get(a)?.has(b)) return undefined;
  if (!seen.has(a)) seen.set(a, new Set());
  seen.get(a)!.add(b);
  for (const [name, t] of a) {
    const u = b.get(name);
    if (u === undefined) return `only one has "${name}"`;
    if (isUnknown(a, name) || isUnknown(b, name)) continue;
    const why = sameField(name, t, u, seen);
    if (why) return why;
  }
  for (const name of b.keys()) if (!a.has(name)) return `only one has "${name}"`;
  return undefined;
}

/** Why two field types differ, or undefined; `[]` fits an array of any element type (milestone 4b). */
function sameField(name: string, t: FieldType, u: FieldType, seen: Map<Shape, Set<Shape>>): string | undefined {
  if (kindName(t) !== kindName(u)) return `"${name}" is ${kindName(t)} in one and ${kindName(u)} in the other`;
  if (isShape(t) && isShape(u)) { const inner = sameShape(t, u, seen); return inner && `in "${name}", ${inner}`; }
  if (!isArrayType(t) || !isArrayType(u)) return undefined;
  if (isRows(t) && isRows(u)) { const inner = sameShape(t.rows, u.rows, seen); return inner && `in the records of "${name}", ${inner}`; }
  return sameArray(t, u, seen) ? `"${name}" is ${fieldTypeName(t)} in one and ${fieldTypeName(u)} in the other` : undefined;
}

/**
 * Why two array types differ, phrased as "numbers and records { a }" (their elements), or
 * undefined. `[]` fits any array type, at any level.
 */
export function sameArray(a: ArrayType, b: ArrayType, seen = new Map<Shape, Set<Shape>>(), depth = 0): string | undefined {
  if (a === b || a === 'empty' || b === 'empty' || depth > MAX_ARRAY_DEPTH) return undefined;
  if (isRows(a) && isRows(b)) { const why = sameShape(a.rows, b.rows, seen); return why && `records { ${fieldList(a.rows)} } and { ${fieldList(b.rows)} }; ${why}`; }
  if (isArrays(a) && isArrays(b)) { const why = sameArray(a.of, b.of, seen, depth + 1); return why && `${elementsName(a)} and ${elementsName(b)}`; }
  return `${elementsName(a)} and ${elementsName(b)}`;
}

/** Why two records or two arrays differ, or undefined; nothing for other types. */
export const whyDifferent = (a: FieldType, b: FieldType): string | undefined =>
  (isShape(a) && isShape(b) ? sameShape(a, b) : isArrayType(a) && isArrayType(b) ? sameArray(a, b) : undefined);

/**
 * `a`, with each `[]` field (`'empty'`) that `b` has as a typed array taking `b`'s type, nested
 * records included (milestone 4b): the branches `{ xs: [] }` and `{ xs: rows }` give `{ xs: rows }`.
 * So does each unknown field that `b` knows.
 * The shapes already match (`sameShape`). Returns `a` itself when nothing changes.
 */
export function refine(a: Shape, b: Shape, seen = new Map<Shape, Map<Shape, Shape>>()): Shape {
  // Shapes can share subshapes and describe exponentially many fields (#316): only shapes with an
  // open field somewhere are walked, and each pair of subshapes once.
  if (a === b || !holdsOpen(a)) return a;
  const done = seen.get(a)?.get(b);
  if (done) return done;
  if (!seen.has(a)) seen.set(a, new Map());
  seen.get(a)!.set(b, a);
  let out: Map<string, FieldType> | undefined;
  for (const [name, t] of a) {
    const u = b.get(name);
    if (u === undefined || isUnknown(b, name)) continue;
    const next = isUnknown(a, name) ? u : refineType(t, u, seen);
    if (next !== t || isUnknown(a, name)) (out ??= new Map(a)).set(name, next);
  }
  if (out) copyUnknown(a, out, name => isUnknown(b, name));
  const result = out ?? a;
  seen.get(a)!.set(b, result);
  return result;
}
/** `a` with every `[]` that `b` types taking `b`'s type, at any level (milestones 4b, 4c). */
export function refineArray(a: ArrayType, b: ArrayType, seen = new Map<Shape, Map<Shape, Shape>>(), depth = 0): ArrayType {
  if (a === 'empty') return b;
  if (depth > MAX_ARRAY_DEPTH) return a;
  if (isRows(a) && isRows(b)) { const rows = refine(a.rows, b.rows, seen); return rows === a.rows ? a : { rows }; }
  if (isArrays(a) && isArrays(b)) { const of = refineArray(a.of, b.of, seen, depth + 1); return of === a.of ? a : { of }; }
  return a;
}
/** One type of `refine`: `[]` takes a typed array's type; records and arrays of records are refined inside. */
export function refineType(t: FieldType, u: FieldType, seen = new Map<Shape, Map<Shape, Shape>>()): FieldType {
  if (isShape(t)) return isShape(u) ? refine(t, u, seen) : t;
  if (!isArrayType(t) || !isArrayType(u)) return t;
  return refineArray(t, u, seen);
}

const emptyHolders = new WeakMap<Shape, boolean>();
const holdsOpen = (shape: Shape): boolean => holdsEmpty(shape) || holdsUnknown(shape);
/** Whether a shape has a field typed by `[]`, in nested records and arrays of records too; memoized per shape. */
function holdsEmpty(shape: Shape): boolean {
  let v = emptyHolders.get(shape);
  if (v === undefined) {
    emptyHolders.set(shape, false);
    v = [...shape.values()].some(t => (isShape(t) ? holdsEmpty(t) : isArrayType(t) && arrayHoldsEmpty(t)));
    emptyHolders.set(shape, v);
  }
  return v;
}
/** Whether an array type has a `[]` anywhere inside. */
function arrayHoldsEmpty(t: ArrayType, depth = 0): boolean {
  if (depth > MAX_ARRAY_DEPTH) return false;
  return t === 'empty' || (isRows(t) && holdsEmpty(t.rows)) || (isArrays(t) && arrayHoldsEmpty(t.of, depth + 1));
}
