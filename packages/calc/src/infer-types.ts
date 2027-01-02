/**
 * The types that inference works with (#316), and what it knows about their variables so far.
 */

/** At most this many levels of nested records in an inferred type. */
export const MAX_TYPE_DEPTH = 64;
/** At most this many distinct parts (records, fields' types, variables) in a function's signature. */
export const MAX_TYPE_PARTS = 2000;
/**
 * A type grew past the limits. Types can double at every call (`fn d(r) { { a: r, b: r } }`
 * applied to itself), so every pass over a type is bounded by depth and the signature by size.
 */
export class TooLarge extends Error {}
export const tooLarge = (): never => { throw new TooLarge(); };
export const LIMIT_MESSAGE = `records nested more than ${MAX_TYPE_DEPTH} levels deep or more than ${MAX_TYPE_PARTS} parts`;

/** `arr`: an array (#406) of elements of type `of`: numbers, records (#507) or arrays (CALC-NESTED milestone 4c). */
export type Term = { k: 'str' } | { k: 'num' } | { k: 'arr'; of: Term } | RecordTerm | VarTerm;
export type RecordTerm = { k: 'rec'; fields: Map<string, Term> };
export type VarTerm = { k: 'var'; id: number };
export const STR: Term = { k: 'str' };
export const NUM: Term = { k: 'num' };
/** An array of numbers. */
export const ARR: Term = { k: 'arr', of: NUM };

/** The type variables of one inference or one call: what each is bound to, and the fields it needs until then. */
export class TypeStore {
  private next = 0;
  private readonly bound = new Map<number, Term>();
  private readonly needs = new Map<number, Map<string, Term>>();
  private readonly loose = new Set<number>();
  /** What is open because of an error or an empty list: variables by id, and the records and arrays in which everything open is. */
  private readonly byError = new Set<number | Term>();
  fresh(): VarTerm { return { k: 'var', id: this.next++ }; }
  /** A variable for a type left open by an error reported elsewhere, or by an empty list: it reports nothing more. */
  unknown(): VarTerm { const v = this.fresh(); this.loose.add(v.id); this.noteByError(v); return v; }
  isLoose(t: Term): boolean { const p = this.prune(t); return p.k === 'var' && this.loose.has(p.id); }
  /**
   * Whether `t` is open only because of an error or an empty list, as an `unknown` type and all that was made one with it
   * or with its parts is (#949). Unlike for an `unknown` one, what the body needs of it is still checked.
   */
  isByError(t: Term): boolean { const p = this.prune(t); return p.k === 'var' && this.byError.has(p.id); }
  /** Notes that what is open in the pruned `t` is so because of an error. Returns whether that is new. */
  noteByError(t: Term): boolean {
    const key = t.k === 'var' ? t.id : t;
    return !this.byError.has(key) && !!this.byError.add(key);
  }
  bind(v: VarTerm, t: Term): void { this.bound.set(v.id, t); }
  /** What `t` is bound to so far: a variable only if nothing is known of it but the fields it needs. */
  prune(t: Term): Term {
    while (t.k === 'var') {
      const b = this.bound.get(t.id);
      if (!b) return t;
      t = b;
    }
    return t;
  }
  /** The fields a variable needs, if any field was read from it or asked of it. */
  needed(v: VarTerm): ReadonlyMap<string, Term> | undefined { return this.needs.get(v.id); }
  /** The fields a variable needs, to add to. */
  needsOf(v: VarTerm): Map<string, Term> {
    let n = this.needs.get(v.id);
    if (!n) this.needs.set(v.id, n = new Map());
    return n;
  }
}

/** How a type reads in a message. */
export function show(store: TypeStore, t: Term): string {
  t = store.prune(t);
  if (t.k === 'str') return 'a string';
  if (t.k === 'num') return 'a number';
  if (t.k === 'arr') {
    const of = store.prune(t.of);
    if (of.k === 'rec') return `an array of records { ${[...of.fields.keys()].join(', ')} }`;
    if (of.k === 'str') return 'an array of strings';
    if (of.k === 'arr') return 'an array of arrays';
    const needs = of.k === 'var' ? [...(store.needed(of)?.keys() ?? [])] : [];
    return needs.length ? `an array of records with ${needs.map(n => `"${n}"`).join(', ')}` : 'an array';
  }
  if (t.k === 'rec') return `a record { ${[...t.fields.keys()].join(', ')} }`;
  const needs = [...(store.needed(t)?.keys() ?? [])];
  return needs.length ? `a record with ${needs.map(n => `"${n}"`).join(', ')}` : 'any value';
}
