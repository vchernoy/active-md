import { MAX_TYPE_DEPTH, type Term, type TypeStore } from './infer-types.js';
import type { ExprOf } from './types.js';

/**
 * What evaluation must know about types, such as the cost of comparing two values. A type can be fixed after the
 * expression that needs it, so the rules leave a note and the facts are written onto the nodes at the end.
 */
export type InferenceNotes = {
  /** `==`, `!=` or `in` on values of type `t`, which may be records (#327). */
  compares(node: ExprOf<'bin'>, t: Term): void;
  /** A fold or scan whose state has type `t` (#482). */
  loops(node: ExprOf<'loop'>, t: Term): void;
  /** A record derived with `with` from one of type `base` (#328). */
  derives(node: ExprOf<'with'>, base: Term): void;
  /** Write the facts onto the nodes, once the whole body is inferred without a problem. */
  write(): void;
};

export function createInferenceNotes(store: TypeStore): InferenceNotes {
  const compared: { node: ExprOf<'bin'>; t: Term }[] = [];
  const states: { node: ExprOf<'loop'>; t: Term }[] = [];
  const derived: { node: ExprOf<'with'>; base: Term }[] = [];
  return {
    compares: (node, t) => { compared.push({ node, t }); },
    loops: (node, t) => { states.push({ node, t }); },
    derives: (node, base) => { derived.push({ node, base }); },
    write() {
      const copied = copiedFields(store);
      for (const { node, t } of states) { const f = copied(t); if (f) node.stateFields = f; }
      // The record shape of a compared value depends on the call, so the number of field comparisons isn't known here.
      for (const { node, t } of compared) {
        const k = store.prune(t).k;
        if (k !== 'num') node.compareSteps = Infinity;
        if (k === 'arr' && node.op !== 'in') node.compareArrays = true;
      }
      // A base whose fields are known once the whole body is inferred (even a parameter, if a later
      // comparison fixed its shape) needn't be evaluated just to list the fields for `==`.
      for (const { node, base } of derived) {
        const b = store.prune(base);
        if (b.k === 'rec') node.all = [...b.fields.keys(), ...(node.add ? node.names ?? [] : [])];
      }
    },
  };
}

/**
 * Counts the fields that copying a record state costs (#482): known from a closed type, otherwise only at the call
 * (Infinity). Types share subtypes, so each record type is counted once (its expanded count can be exponential in its
 * depth); past MAX_SAFE_INTEGER it is Infinity.
 */
function copiedFields(store: TypeStore): (t: Term) => number {
  const counted = new Map<Term, number>();
  const count = (t: Term, depth = 0): number => {
    const p = store.prune(t);
    // An array state is shared, never copied (CALC-NESTED milestone 4c), but records in it are
    // materialized at each step, at a cost known only at run time (#529 review).
    if (p.k === 'num' || p.k === 'str') return 0;
    if (p.k === 'arr') return holdsRecords(store, p) ? Infinity : 0;
    if (p.k !== 'rec' || depth > MAX_TYPE_DEPTH) return Infinity;
    let n = counted.get(p);
    if (n === undefined) {
      n = 0;
      // An array field is shared, not copied: one step (CALC-NESTED milestone 4b).
      for (const f of p.fields.values()) n += 1 + count(f, depth + 1);
      if (n > Number.MAX_SAFE_INTEGER) n = Infinity;
      counted.set(p, n);
    }
    return n;
  };
  return t => count(t);
}

/** Whether an array may hold records (an element still open may become one). */
function holdsRecords(store: TypeStore, t: Term, depth = 0): boolean {
  const p = store.prune(t);
  if (p.k !== 'arr' || depth > MAX_TYPE_DEPTH) return p.k !== 'num' && p.k !== 'str';
  const of = store.prune(p.of);
  return of.k === 'arr' ? holdsRecords(store, of, depth + 1) : of.k !== 'num' && of.k !== 'str';
}
