import { describe, expect, it } from 'vitest';
import { createInferenceNotes } from '../src/infer-notes.js';
import { createOperands } from '../src/infer-operands.js';
import { createPendingChecks } from '../src/infer-pending.js';
import { createSignature, instantiate } from '../src/infer-signature.js';
import { ARR, NUM, STR, TypeStore, type Term } from '../src/infer-types.js';
import type { Expr, ExprOf, Span } from '../src/types.js';

const at = (start: number): Span => ({ block: 'b', start, end: start + 1, line: 1, column: start + 1 });
const ref = (name: string, start: number): Expr => ({ kind: 'ref', name, span: at(start) });
const rec = (fields: Record<string, Term>): Term => ({ k: 'rec', fields: new Map(Object.entries(fields)) });

function setup() {
  const store = new TypeStore();
  const problems: string[] = [];
  const fail = (span: Span, message: string) => { problems.push(`${span.start}: ${message}`); };
  const notes = createInferenceNotes(store);
  const pending = createPendingChecks(store, createOperands(store, fail), notes, fail);
  const membership = (t: Term, of: Term): ExprOf<'bin'> => {
    const node: ExprOf<'bin'> = { kind: 'bin', op: 'in', left: ref('x', 1), right: ref('xs', 6), span: at(0) };
    pending.membership(node, t, of);
    return node;
  };
  return { store, problems, notes, pending, membership };
}

describe('checks at the end of a body', () => {
  it('fixes the left side of `in` to the type of an element, and notes its cost', () => {
    const { store, problems, notes, pending, membership } = setup();
    const open = store.fresh();
    const number = membership(open, NUM), record = membership(rec({ a: NUM }), rec({ a: NUM }));
    pending.run();
    notes.write();
    expect(problems).toEqual([]);
    expect(store.prune(open)).toBe(NUM);
    expect([number.compareSteps, record.compareSteps]).toEqual([undefined, Infinity]);
  });

  it('reports a membership that can never hold, at the left side if its type is free', () => {
    const { store, problems, pending, membership } = setup();
    const self = store.fresh();
    membership(STR, NUM);
    membership(rec({ a: NUM }), STR);
    membership(NUM, ARR);
    membership(self, { k: 'arr', of: self });
    pending.run();
    expect(problems).toEqual([
      '0: "in" compares a string with an array of numbers; the types can never be equal',
      '0: "in" compares a record { a } with an array of strings; the types can never be equal',
      '0: "in" compares a number with an array of arrays; the types can never be equal',
      '1: "in" compares any value with an array of arrays; the types can never be equal',
    ]);
  });

  it('checks min and max of a value whose type was open', () => {
    const { store, problems, pending } = setup();
    const [free, string, strings] = [store.fresh(), store.fresh(), store.fresh()] as const;
    [free, string, strings].forEach((t, i) => pending.extremum('max', t, ref('v', i)));
    store.bind(string, STR);
    store.bind(strings, { k: 'arr', of: STR });
    expect([...pending.run()]).toEqual([free.id]);
    expect(problems).toEqual([
      '1: max takes a number or an array, not a string',
      '2: the elements of "v" must be numbers here: an element is a string, but a number is needed',
    ]);
  });

  it('checks a call at the argument at fault, once', () => {
    const { store, problems, pending } = setup();
    const own = new TypeStore(), m = own.fresh();
    const sig = createSignature(own, [m], NUM, [m.id]);
    const call = (start: number) => {
      const copy = instantiate(store, sig);
      pending.call({ fn: 'top', sig, copy, span: at(start), args: [ref('v', start + 4)] });
      return copy.vars.get(0)!;
    };
    const free = call(10);
    store.bind(call(20), { k: 'arr', of: rec({ a: NUM }) });
    expect([...pending.run()]).toEqual([free.id]);
    expect(problems).toEqual(['24: top takes min or max of this array, which holds records { a }; pass a column, such as for r in … do r.a']);
  });
});
