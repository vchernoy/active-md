import type { InferenceNotes } from './infer-notes.js';
import type { Operands } from './infer-operands.js';
import { callConstraints, type CallCopy } from './infer-signature.js';
import { show, type Term, type TypeStore } from './infer-types.js';
import { unify } from './infer-unify.js';
import type { Fail } from './inference.js';
import type { Expr, ExprOf, Signature, Span } from './types.js';

/** A call to a document function: the function as messages name it, where its arguments are written, and its copy of the signature. */
export type PendingCall = { fn: string; sig: Signature; copy: CallCopy; span: Span; args: readonly Expr[] };

/** Checks that need the types of the whole body, so they wait until it is inferred. */
export type PendingChecks = {
  /** `node`, `e in xs` (#423): `e` of type `t` is compared with elements of type `of`. */
  membership(node: ExprOf<'bin'>, t: Term, of: Term): void;
  /** `min` or `max`, written in the body, of the one value `at`, whose type `t` is still open (#507). */
  extremum(fn: string, t: Term, at: Expr): void;
  call(call: PendingCall): void;
  /** Check them all. Gives the variables that hold a number or an array of numbers, by `min` or `max` of them here or in a call. */
  run(): ReadonlySet<number>;
};

export function createPendingChecks(store: TypeStore, operands: Operands, notes: InferenceNotes, fail: Fail): PendingChecks {
  const memberships: { node: ExprOf<'bin'>; t: Term; of: Term }[] = [];
  const calls: PendingCall[] = [];
  /** `at` is absent for a value that a call passes to `min` or `max`: the call's own check reports it. */
  const extrema: { fn: string; t: Term; at?: Expr }[] = [];
  return {
    membership: (node, t, of) => { memberships.push({ node, t, of }); },
    extremum: (fn, t, at) => { extrema.push({ fn, t, at }); },
    call(call) {
      calls.push(call);
      for (const id of call.sig.numbers ?? []) { const t = call.copy.vars.get(id); if (t) extrema.push({ fn: call.fn, t }); }
    },
    run() {
      // The left side of `in` has the element type (#423, #507), an array for an array of arrays (CALC-NESTED milestone 4c).
      for (const { node, t, of } of memberships) {
        const left = store.prune(t), elements = elementsName(store, of);
        if (unify(store, of, t)) {
          fail(left.k === 'var' && !store.needed(left)?.size ? node.left.span : node.span, `"in" compares ${show(store, left)} with an array of ${elements}; the types can never be equal`);
        } else notes.compares(node, t);
      }
      // Through calls: min/max of an array of records.
      for (const c of calls) for (const p of callConstraints(store, c.fn, c.sig, c.copy)) fail(p.index !== undefined ? c.args[p.index]!.span : c.span, p.message);
      const numbers = new Set<number>();
      for (const { fn, t, at } of extrema) {
        const p = store.prune(t);
        if (p.k === 'var') numbers.add(p.id);
        else if (at && p.k === 'str') fail(at.span, `${fn} takes a number or an array, not a string`);
        else if (at && p.k === 'arr') operands.numbers({ e: at, of: p.of }, at, fn);
      }
      return numbers;
    },
  };
}

/** The elements of an array of `t`, as a message names them. */
function elementsName(store: TypeStore, t: Term): string {
  const of = store.prune(t);
  switch (of.k) {
    case 'rec': return `records { ${[...of.fields.keys()].join(', ')} }`;
    case 'num': return 'numbers';
    case 'str': return 'strings';
    case 'arr': return 'arrays';
    case 'var': return 'its elements';
  }
}
