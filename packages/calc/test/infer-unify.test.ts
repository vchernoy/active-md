import { describe, expect, it } from 'vitest';
import { ARR, MAX_TYPE_DEPTH, NUM, show, STR, TooLarge, TypeStore, type Term } from '../src/infer-types.js';
import { occurs, unify } from '../src/infer-unify.js';

const rec = (fields: Record<string, Term>): Term => ({ k: 'rec', fields: new Map(Object.entries(fields)) });
const arr = (of: Term): Term => ({ k: 'arr', of });
const nested = (levels: number, inner: Term): Term => (levels ? rec({ v: nested(levels - 1, inner) }) : inner);

describe('unify', () => {
  it('binds a variable on either side, and everything bound to it', () => {
    const store = new TypeStore();
    const a = store.fresh(), b = store.fresh();
    expect(unify(store, a, b)).toBeUndefined();
    expect(unify(store, STR, b)).toBeUndefined();
    expect(store.prune(a)).toBe(STR);
    expect(unify(store, a, NUM)).toBe('is a number, but a string is needed');
  });

  it('says what the actual type is and what is needed', () => {
    const store = new TypeStore();
    expect(unify(store, NUM, rec({ a: NUM, b: STR }))).toBe('is a record { a, b }, but a number is needed');
    expect(unify(store, rec({ a: NUM }), rec({ b: NUM }))).toBe('has no field "a"');
    expect(unify(store, rec({ a: NUM }), rec({ a: NUM, b: NUM }))).toBe('has a field "b" that a record { a } doesn\'t have');
    expect(unify(store, rec({ a: rec({ b: NUM }) }), rec({ a: rec({ b: STR }) }))).toBe('has a field "a" that has a field "b" that is a string, but a number is needed');
  });

  it('names the elements of arrays that differ, and why only when both hold the same kind', () => {
    const store = new TypeStore();
    expect(unify(store, ARR, arr(STR))).toBe('is an array of strings, but an array of numbers is needed');
    expect(unify(store, arr(rec({ a: NUM })), arr(rec({ b: NUM })))).toBe('is an array of records { b }, but an array of records { a } is needed: an element has no field "a"');
    expect(unify(store, arr(store.fresh()), ARR)).toBeUndefined();
  });

  it('checks the fields that a variable needs when it is bound', () => {
    const store = new TypeStore();
    const reads = (name: string, type: Term) => { const v = store.fresh(); store.needsOf(v).set(name, type); return v; };
    expect(unify(store, reads('a', NUM), rec({ a: NUM, b: NUM }))).toBeUndefined();
    expect(unify(store, reads('a', NUM), rec({ b: NUM }))).toBe('has no field "a"');
    expect(unify(store, rec({ b: NUM }), reads('a', NUM))).toBe('is used with a field "a" that a record { b } doesn\'t have');
    expect(unify(store, reads('a', NUM), rec({ a: STR }))).toBe('has a field "a" that is a string, but a number is needed');
    expect(unify(store, reads('a', NUM), NUM)).toBe('is a number, but a record with "a" is needed');
    expect(unify(store, NUM, reads('a', NUM))).toBe('is used as a record with "a", but a number is needed');
  });

  it('joins the needs of two variables', () => {
    const store = new TypeStore();
    const a = store.fresh(), b = store.fresh(), open = store.fresh();
    store.needsOf(a).set('x', NUM).set('y', open);
    store.needsOf(b).set('y', STR).set('z', NUM);
    expect(unify(store, a, b)).toBeUndefined();
    expect(store.prune(a)).toBe(b);
    expect([...store.needed(b)!.keys()]).toEqual(['y', 'z', 'x']);
    expect(store.prune(open)).toBe(STR);
    expect(show(store, a)).toBe('a record with "y", "z", "x"');
  });

  it('refuses a type that would contain itself', () => {
    const store = new TypeStore();
    const v = store.fresh(), w = store.fresh();
    expect(unify(store, v, arr(v))).toBe('would have to contain itself');
    store.needsOf(v).set('self', w);
    expect(occurs(store, w.id, v)).toBe(true);
    expect(occurs(store, v.id, w)).toBe(false);
    // The record bound to its own field, and the field bound to its record.
    expect(unify(store, v, w)).toBe('would need a field "self" that contains the record itself');
    const r = store.fresh(), s = store.fresh();
    store.needsOf(r).set('a', s);
    expect(unify(store, s, r)).toBe('would have to contain itself');
  });

  it('keeps why a type is open, for the other side and for all its parts (#949)', () => {
    const store = new TypeStore();
    const needing = (type: Term) => { const v = store.fresh(); store.needsOf(v).set('a', type); return v; };
    const openFor = (t: Term) => [store.isOpenFor('error', t), store.isOpenFor('parameter', t)];
    // Whichever side it is on, and in what a variable needs, in records and in arrays.
    const [needed, field, element] = [store.fresh(), store.fresh(), store.fresh()];
    expect(unify(store, store.unknown(), needing(needed))).toBeUndefined();
    expect(unify(store, rec({ x: field }), store.unknown())).toBeUndefined();
    expect(unify(store, store.unknown(), arr(element))).toBeUndefined();
    expect([needed, field, element].map(openFor)).toEqual([[true, false], [true, false], [true, false]]);
    const parameter = store.fresh(), part = store.fresh();
    store.openFor('parameter', parameter);
    expect(unify(store, needing(part), parameter)).toBeUndefined();
    expect(openFor(part)).toEqual([false, true]);
    expect(unify(store, needed, part)).toBeUndefined();
    expect([needed, part, store.fresh(), NUM].map(openFor)).toEqual([[true, true], [true, true], [false, false], [false, false]]);
  });

  it('does not copy open reasons when binding fails (#949)', () => {
    const store = new TypeStore();
    const broken = store.unknown();
    const otherField = store.fresh();
    store.needsOf(broken).set('a', NUM);
    expect(unify(store, broken, rec({ b: otherField }))).toBe('has no field "a"');
    expect(store.isOpenFor('error', otherField)).toBe(false);
    const param = store.fresh();
    store.openFor('parameter', param);
    store.needsOf(param).set('a', NUM);
    expect(unify(store, param, arr(store.fresh()))).toContain('is an array');
    const elem = store.fresh();
    expect(unify(store, broken, arr(elem))).toContain('is an array');
    expect(store.isOpenFor('error', elem)).toBe(false);
    // A variable with both reasons must copy both onto a fresh variable (not exhaust a single-use generator).
    const both = store.unknown(), fresh = store.fresh();
    store.openFor('parameter', both);
    expect(unify(store, both, fresh)).toBeUndefined();
    expect([store.isOpenFor('error', fresh), store.isOpenFor('parameter', fresh)]).toEqual([true, true]);
    const fresh2 = store.fresh();
    expect(unify(store, fresh2, both)).toBeUndefined();
    expect([store.isOpenFor('error', fresh2), store.isOpenFor('parameter', fresh2)]).toEqual([true, true]);
  });

  it('compares a shared part once', () => {
    const store = new TypeStore();
    // 2^60 parts when written out.
    const doubled = (inner: Term): Term => { let t = inner; for (let i = 0; i < 60; i++) t = rec({ a: t, b: t }); return t; };
    expect(unify(store, doubled(rec({ x: NUM })), doubled(rec({ x: NUM })))).toBeUndefined();
  });

  it('gives up on a type past the depth limit', () => {
    const store = new TypeStore();
    expect(unify(store, nested(MAX_TYPE_DEPTH, NUM), nested(MAX_TYPE_DEPTH, NUM))).toBeUndefined();
    expect(() => unify(store, nested(MAX_TYPE_DEPTH + 1, NUM), nested(MAX_TYPE_DEPTH + 1, NUM))).toThrow(TooLarge);
  });
});

describe('show', () => {
  it('reads as a noun in a message', () => {
    const store = new TypeStore();
    const rows = store.fresh();
    store.needsOf(rows).set('p', NUM).set('q', NUM);
    expect([STR, NUM, ARR, arr(STR), arr(ARR), arr(rec({ a: NUM })), arr(rows), rec({ a: NUM, b: NUM }), rows, store.fresh()].map(t => show(store, t))).toEqual([
      'a string', 'a number', 'an array', 'an array of strings', 'an array of arrays', 'an array of records { a }', 'an array of records with "p", "q"', 'a record { a, b }', 'a record with "p", "q"', 'any value',
    ]);
  });
});
