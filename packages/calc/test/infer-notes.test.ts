import { describe, expect, it } from 'vitest';
import { createInferenceNotes } from '../src/infer-notes.js';
import { ARR, MAX_TYPE_DEPTH, NUM, STR, TypeStore, type Term } from '../src/infer-types.js';
import type { ExprOf, Span } from '../src/types.js';

const span: Span = { block: 'b', start: 0, end: 0, line: 1, column: 1 };
const one: ExprOf<'num'> = { kind: 'num', value: 1, span };
const rec = (fields: Record<string, Term>): Term => ({ k: 'rec', fields: new Map(Object.entries(fields)) });
const comparison = (op: ExprOf<'bin'>['op']): ExprOf<'bin'> => ({ kind: 'bin', op, left: one, right: one, span });

describe('notes for evaluation', () => {
  it('the cost of a comparison is known only for numbers', () => {
    const store = new TypeStore(), notes = createInferenceNotes(store);
    const open = store.fresh(), numbers = comparison('=='), strings = comparison('!='), arrays = comparison('=='), member = comparison('in');
    notes.compares(numbers, open);
    notes.compares(strings, STR);
    notes.compares(arrays, ARR);
    notes.compares(member, ARR);
    // The type is fixed after the comparison.
    store.bind(open, NUM);
    notes.write();
    expect(numbers).not.toHaveProperty('compareSteps');
    expect([strings.compareSteps, strings.compareArrays]).toEqual([Infinity, undefined]);
    expect([arrays.compareSteps, arrays.compareArrays]).toEqual([Infinity, true]);
    expect([member.compareSteps, member.compareArrays]).toEqual([Infinity, undefined]);
  });

  it('the fields of a record state, which each step copies', () => {
    const store = new TypeStore();
    const fields = (t: Term): number | undefined => {
      const notes = createInferenceNotes(store);
      const loop: ExprOf<'loop'> = { kind: 'loop', mode: 'fold', state: 's', stateSpan: span, init: one, name: 'x', nameSpan: span, over: one, body: one, span };
      notes.loops(loop, t);
      notes.write();
      return loop.stateFields;
    };
    expect([fields(NUM), fields(ARR), fields({ k: 'arr', of: ARR })]).toEqual([undefined, undefined, undefined]);
    expect(fields(rec({ a: NUM, b: rec({ c: NUM, d: ARR }) }))).toBe(4);
    // Known only at the call: an open type, and an array that holds, or may hold, records.
    for (const t of [store.fresh(), rec({ a: store.fresh() }), { k: 'arr', of: rec({ a: NUM }) }, { k: 'arr', of: { k: 'arr', of: store.fresh() } }] as Term[]) expect(fields(t)).toBe(Infinity);
    let deep: Term = NUM, doubled: Term = NUM;
    for (let i = 0; i <= MAX_TYPE_DEPTH + 1; i++) deep = rec({ v: deep });
    for (let i = 0; i < 60; i++) doubled = rec({ a: doubled, b: doubled });
    expect([fields(deep), fields(doubled)]).toEqual([Infinity, Infinity]);
  });

  it('all the fields of a derived record, when its base is known at the end', () => {
    const store = new TypeStore(), notes = createInferenceNotes(store);
    const derived = (add: boolean): ExprOf<'with'> => ({ kind: 'with', base: one, rec: one, add, opSpan: span, names: ['b'], span });
    const replaced = derived(false), added = derived(true), open = derived(false), base = store.fresh();
    notes.derives(replaced, base);
    notes.derives(added, base);
    notes.derives(open, store.fresh());
    store.bind(base, rec({ a: NUM, b: NUM }));
    notes.write();
    expect([replaced.all, added.all, open.all]).toEqual([['a', 'b'], ['a', 'b', 'b'], undefined]);
  });
});
