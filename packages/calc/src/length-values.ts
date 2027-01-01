import { disjoint, EMPTY, followed, PICKED, union, type Deps } from './length-deps.js';
import type { Work } from './length-work.js';

/**
 * The lengths an array can have (CALC-NESTED "Lengths"): the smallest and the largest, over every
 * input value in the declared ranges. `element` is the same for the elements of an array of arrays
 * (the union over its elements), when it is known.
 */
export type LengthRange = { readonly min: number; readonly max: number; readonly element?: LengthRange };

/**
 * The abstract values of the length analysis. For a number it is an interval, and for an array a length
 * interval and the abstract value of its elements (their union). Records hold their fields, which
 * stay lazy as in evaluation.
 *
 * Besides the intervals, each value carries what the index checks need to avoid false warnings:
 * `exact` (both ends are reached for some inputs), `deps` (the inputs it depends on, so a length
 * and an index that depend on the same input are never compared as if independent), `int` (a whole
 * number) and `safe` (evaluating it can't fail, so `len(xs)` of a known length can fold).
 */
export type Value = Num | Arr | Rec | Str;
export type Num = { k: 'num'; lo: number; hi: number; int: boolean; exact: boolean; deps: Deps; safe: boolean };
/** `loose`: from an array input whose lengths are not declared. */
export type Len = { min: number; max: number; exact: boolean; deps: Deps; loose?: boolean };
export type Arr = { k: 'arr'; len?: Len; elem?: Value; safe: boolean };
/** `picked`: read by an index, so its fields are PICKED. */
export type Rec = { k: 'rec'; safe: boolean; fields: ReadonlyMap<string, Lazy>; picked?: boolean };
/** Text contributes to array cardinality but never supplies a numeric interval. */
export type Str = { k: 'str'; safe: boolean };
/** A value that is analysed when it is first read. `guards`: what the conditions at that read depend on. */
export type Lazy = { force(guards: Deps): Value | undefined };

export const num = (lo: number, hi: number, o: Partial<Num> = {}): Num => ({ k: 'num', lo, hi, int: false, exact: false, deps: EMPTY, safe: false, ...o });
export const point = (v: number): Num => num(v, v, { int: Number.isInteger(v), exact: true, safe: Number.isFinite(v) });
export const str = (safe: boolean): Str => ({ k: 'str', safe });
export const isPoint = (v: Value | undefined): v is Num => v?.k === 'num' && v.lo === v.hi && Number.isFinite(v.lo);
export const known = (v: Value | undefined): Lazy => ({ force: () => v });

/** `v` as read by an index (`PICKED`). One whole number is what it is, whichever element it comes from. */
export function picked(v: Value, work: Work): Value {
  if (v.k === 'num' && v.lo !== v.hi) return { ...v, deps: union(v.deps, new Set([PICKED]), work) };
  if (v.k === 'arr' && v.len) return { ...v, len: { ...v.len, deps: union(v.len.deps, new Set([PICKED]), work) } };
  return v.k === 'rec' ? { ...v, picked: true } : v;
}
/** A value that has been computed: reading it again can't fail (an element of a made array, a `for` name). */
export function made(v: Value | undefined): Value | undefined {
  if (v?.k === 'num' || v?.k === 'str') return { ...v, safe: true };
  if (v?.k !== 'arr') return v;
  const elem = made(v.elem);
  return { k: 'arr', ...(v.len ? { len: v.len } : {}), ...(elem ? { elem } : {}), safe: true };
}

/** The union of two values; `exact` only when the caller knows both ends are reached. `deps`: what decides which of the two it is. */
export function hull(a: Value | undefined, b: Value | undefined, work: Work, exact = false, deps: Deps = EMPTY): Value | undefined {
  if (!a || !b) return undefined;
  if (a.k === 'num' && b.k === 'num') {
    const same = a.lo === b.lo && a.hi === b.hi && a.lo === a.hi;
    return num(Math.min(a.lo, b.lo), Math.max(a.hi, b.hi), {
      int: a.int && b.int, exact: same ? a.exact && b.exact && !followed(deps) : exact && a.exact && b.exact,
      deps: union(union(a.deps, b.deps, work), deps, work), safe: a.safe && b.safe,
    });
  }
  if (a.k === 'str' && b.k === 'str') return str(a.safe && b.safe);
  if (a.k === 'arr' && b.k === 'arr') {
    const len = a.len && b.len ? {
      min: Math.min(a.len.min, b.len.min), max: Math.max(a.len.max, b.len.max), exact: exact && a.len.exact && b.len.exact,
      deps: union(union(a.len.deps, b.len.deps, work), deps, work), ...(a.len.loose || b.len.loose ? { loose: true } : {}),
    } : undefined;
    const elem = !a.len || a.len.max ? !b.len || b.len.max ? hull(a.elem, b.elem, work) : a.elem : b.elem;
    return { k: 'arr', ...(len ? { len } : {}), ...(elem ? { elem } : {}), safe: a.safe && b.safe };
  }
  return a.k === 'rec' && b.k === 'rec' ? recordUnion(a, b, work) : undefined;
}
function recordUnion(a: Rec, b: Rec, work: Work): Rec | undefined {
  if (a.fields.size !== b.fields.size) return undefined;
  work.entries(2 * a.fields.size);
  const fields = new Map<string, Lazy>();
  for (const [name, x] of a.fields) {
    const y = b.fields.get(name);
    if (!y) return undefined;
    fields.set(name, fieldUnion(x, y, work));
  }
  return { k: 'rec', fields, safe: a.safe && b.safe, ...(a.picked || b.picked ? { picked: true } : {}) };
}
/**
 * Read once: in a chain of `if`s whose branches hold the same record, each union is read by both sides of the next one.
 * Unions nest thousands deep, each inside the `force` of the next: one more argument or local there is stack for each of them.
 */
function fieldUnion(x: Lazy, y: Lazy, work: Work): Lazy {
  let read = false;
  let v: Value | undefined;
  return {
    force: guards => {
      if (read || !work.openUnion()) return v;
      try {
        v = hull(x.force(guards), y.force(guards), work);
        read = true;
      } finally { work.closeUnion(); }
      return v;
    },
  };
}

/** Whether two branch values depend on nothing in common with the condition (so the union's ends are reached). */
export function disjointFrom(a: Value | undefined, b: Value | undefined, deps: Deps): boolean {
  const of = (v: Value | undefined): Deps => (v?.k === 'num' ? v.deps : v?.k === 'arr' ? v.len?.deps ?? EMPTY : EMPTY);
  return disjoint(of(a), deps) && disjoint(of(b), deps);
}

/** The lengths of an array's value, for a host. */
export function toRange(v: Value | undefined): LengthRange | undefined {
  if (v?.k !== 'arr' || !v.len) return undefined;
  const element = v.elem?.k === 'arr' ? toRange(v.elem) : undefined;
  return { min: v.len.min, max: v.len.max, ...(element ? { element } : {}) };
}
