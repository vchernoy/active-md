import { describe } from './expr-facts.js';
import { NUM, show, type Term, type TypeStore } from './infer-types.js';
import { unify } from './infer-unify.js';
import type { Fail, Walked } from './inference.js';
import type { Expr } from './types.js';

/** An array and the type of its elements (#507). */
export type WalkedArray = { e: Expr; of: Term };

/** What an operator or a built-in function needs its operands to be. Each check gives the operand's expression, also when it fails. */
export type Operands = {
  number(w: Walked, at: Expr): Expr;
  /** An array where one is needed (#406): a for source, an aggregate's argument, an indexed value. */
  array(w: Walked, at: Expr, need: string): WalkedArray;
  /** An array of numbers where one is needed (#507): `sum`, `mean`, `all`, `any`, and `min`/`max` of one array; a column hint for records. */
  numbers(array: WalkedArray, at: Expr, fn: string): Expr;
};

/** An expression as a message names it. */
export const named = (e: Expr): string => { const d = describe(e); return d ? `"${d}"` : 'this value'; };

export function createOperands(store: TypeStore, fail: Fail): Operands {
  return {
    number(w, at) {
      if (store.prune(w.t).k === 'arr') {
        const d = describe(at);
        fail(at.span, d ? `"${d}" is an array; use sum(${d}), len(${d}), mean(${d}), min(${d}) or max(${d}) to get a number from it` : 'this is an array; use sum(…), len(…), mean(…), min(…) or max(…) to get a number from it');
        return w.e;
      }
      const why = unify(store, NUM, w.t);
      if (why) fail(at.span, `${named(at)} ${why}`);
      return w.e;
    },
    array(w, at, need) {
      const t = store.prune(w.t);
      if (t.k === 'arr') return { e: w.e, of: t.of };
      if (t.k === 'var' && store.isLoose(t)) return { e: w.e, of: store.unknown() };
      if (t.k !== 'var') {
        fail(at.span, `${need}; ${named(at)} is ${t.k === 'rec' ? 'a record' : show(store, t)}`);
        return { e: w.e, of: store.unknown() };
      }
      const of = store.fresh();
      const why = unify(store, { k: 'arr', of }, w.t);
      if (why) fail(at.span, `${named(at)} ${why}`);
      return { e: w.e, of };
    },
    numbers(array, at, fn) {
      const of = store.prune(array.of);
      if (of.k === 'rec') {
        const d = describe(at), fields = [...of.fields.keys()];
        fail(at.span, `${fn} needs an array of numbers; ${d ? `"${d}"` : 'this'} is an array of records { ${fields.join(', ')} }: use a column, such as ${fn}(for r in ${d ?? '…'} do r.${fields[0]})`);
        return array.e;
      }
      const why = unify(store, NUM, array.of);
      if (why) fail(at.span, `the elements of ${named(at)} must be numbers here: an element ${why}`);
      return array.e;
    },
  };
}
