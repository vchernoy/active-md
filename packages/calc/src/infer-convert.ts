/** Types as records have them (shapes.ts), to and from the types of inference. */
import { ARR, MAX_TYPE_DEPTH, NUM, STR, tooLarge, type TypeStore, type Term } from './infer-types.js';
import { isArrayType, isRows, isUnknown, markUnknown, type Type } from './shapes.js';
import type { ArraysOf, ArrayType, FieldType, Shape } from './types.js';

/** A resolver shape as a store type; a field of unknown type, as an error or an empty list leaves it, is a fresh variable. */
function fromShape(store: TypeStore, shape: Shape, memo = new Map<Shape, Term>(), depth = 0): Term {
  if (depth > MAX_TYPE_DEPTH) tooLarge();
  const done = memo.get(shape);
  if (done) return done;
  const fields = new Map<string, Term>();
  const out: Term = { k: 'rec', fields };
  memo.set(shape, out);
  // An array field (CALC-NESTED milestone 4b) is an array of numbers, of records, of arrays (4c), or of an open type (`[]`).
  for (const [name, t] of shape) fields.set(name, isUnknown(shape, name) ? store.unknown() : t === 'string' ? STR : t === 'number' ? NUM : isArrayType(t) ? fromArray(store, t, memo, depth + 1) : fromShape(store, t, memo, depth + 1));
  return out;
}
/** A resolver array type as a store type: `[]` (at any level) has a fresh element type. */
function fromArray(store: TypeStore, t: ArrayType, memo = new Map<Shape, Term>(), depth = 0): Term {
  if (depth > MAX_TYPE_DEPTH) tooLarge();
  if (t === 'strings') return { k: 'arr', of: STR };
  if (t === 'array') return ARR;
  if (t === 'empty') return { k: 'arr', of: store.fresh() };
  if (isRows(t)) return { k: 'arr', of: fromShape(store, t.rows, memo, depth + 1) };
  return { k: 'arr', of: fromArray(store, (t as ArraysOf).of, memo, depth + 1) };
}
/** A resolver type as a store type. */
export function fromType(store: TypeStore, t: Type): Term {
  return t === 'string' ? STR : t === 'number' ? NUM : t === 'unknown' ? store.unknown() : isArrayType(t) ? fromArray(store, t) : fromShape(store, t as Shape);
}

/**
 * A store type as a resolver type: a number, an exact shape, or unknown if it is still open. A
 * type stays open because of an error elsewhere (a name or function with an error), or because
 * nothing fixes it: "pos" in `for r in rows do { pos: r.pos }`, when `rows` is `[]`. An open
 * field keeps its record's shape: it is marked unknown, so reading it reports nothing more.
 * Evaluation reaches the error, or finds no element. But an open type can also be that of a
 * value that exists, as in `if len(rows) == 0 then p else rows[0].pos`, so it proves no error (#964).
 */
export function toType(store: TypeStore, t: Term, memo = new Map<Term, Type>(), depth = 0): Type {
  if (depth > MAX_TYPE_DEPTH) tooLarge();
  t = store.prune(t);
  const done = memo.get(t);
  if (done) return done;
  if (t.k === 'str') return 'string';
  if (t.k === 'num') return 'number';
  if (t.k === 'arr') {
    // Keep an unresolved empty element type across the resolver boundary (#512).
    const of = store.prune(t.of);
    // An open element that needs fields (from `[]`) is a record whose shape the call doesn't fix: an
    // array of records with those fields, each marked unknown, so reading one reports nothing more.
    if (of.k === 'var' && store.needed(of)?.size) {
      const shape = new Map<string, FieldType>();
      for (const [name, need] of store.needed(of)!) {
        const ft = toType(store, need, memo, depth + 1);
        if (ft !== 'number' && ft !== 'unknown') shape.set(name, ft);
        else { shape.set(name, 'number'); markUnknown(shape, name); }
      }
      return { rows: shape };
    }
    // An array of arrays (CALC-NESTED milestone 4c) keeps its element array type.
    if (of.k === 'arr') { const inner = toType(store, of, memo, depth + 1); return isArrayType(inner) ? { of: inner } : 'unknown'; }
    if (of.k === 'str') return 'strings';
    if (of.k !== 'rec') return of.k === 'var' ? 'empty' : 'array';
    const rows = toType(store, of, memo, depth + 1);
    return typeof rows === 'object' && rows instanceof Map ? { rows } : 'unknown';
  }
  if (t.k === 'var') return 'unknown';
  const fields = new Map<string, FieldType>();
  memo.set(t, fields);
  for (const [name, f] of t.fields) {
    // A field may hold an array (CALC-NESTED milestone 4b); one still open is unknown.
    const ft = toType(store, f, memo, depth + 1);
    if (ft === 'unknown') { fields.set(name, 'number'); markUnknown(fields, name); }
    else fields.set(name, ft);
  }
  return fields;
}
