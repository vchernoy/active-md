import { describe, expect, it } from 'vitest';
import { EMPTY, PICKED } from '../src/length-deps.js';
import { disjointFrom, hull, isPoint, known, made, num, picked, point, str, toRange, type Arr, type Len, type Rec, type Value } from '../src/length-values.js';
import { Work } from '../src/length-work.js';

const work = new Work(1);
const on = (...names: string[]): ReadonlySet<string> => new Set(names);
const exact = (lo: number, hi: number, ...deps: string[]): Value => num(lo, hi, { exact: true, int: true, safe: true, deps: on(...deps) });
const array = (min: number, max: number, elem?: Value, more: Partial<Len> = {}): Arr => ({ k: 'arr', len: { min, max, exact: true, deps: EMPTY, ...more }, ...(elem ? { elem } : {}), safe: true });
const record = (fields: Record<string, Value | undefined>): Rec => ({ k: 'rec', safe: true, fields: new Map(Object.entries(fields).map(([name, v]) => [name, known(v)])) });
const field = (v: Value | undefined, name: string): Value | undefined => (v?.k === 'rec' ? v.fields.get(name)?.force(EMPTY) : undefined);

describe('one number', () => {
  it('is whole and finite as the number is', () => {
    expect(point(3)).toEqual({ k: 'num', lo: 3, hi: 3, int: true, exact: true, deps: EMPTY, safe: true });
    expect(point(0.5)).toMatchObject({ int: false, safe: true });
    expect(point(Infinity)).toMatchObject({ int: false, safe: false });
    expect([point(3), point(Infinity), num(1, 2), str(true), undefined].map(isPoint)).toEqual([true, false, false, false, false]);
  });
});

describe('the union of two values', () => {
  it('covers both numbers, and depends on what they and the choice depend on', () => {
    expect(hull(exact(1, 2, 'a'), exact(5, 9, 'b'), work, true, on('c'))).toEqual(exact(1, 9, 'a', 'b', 'c'));
    expect(hull(num(1, 2, { int: true }), num(0, 1.5), work, true)).toMatchObject({ lo: 0, hi: 2, int: false, safe: false });
  });

  it('reaches its ends only when the caller knows it and both values reach theirs', () => {
    expect(hull(exact(1, 2), exact(5, 9), work, false)).toMatchObject({ exact: false });
    expect(hull(exact(1, 2), num(5, 9), work, true)).toMatchObject({ exact: false });
    // The same number on both sides is reached, whichever it is, unless an input decides.
    expect(hull(point(4), point(4), work, false)).toMatchObject({ lo: 4, hi: 4, exact: true });
    expect(hull(point(4), point(4), work, false, on('c'))).toMatchObject({ exact: false });
    expect(hull(point(4), point(4), work, false, on(PICKED))).toMatchObject({ exact: true });
  });

  it('covers the lengths and the elements of two arrays', () => {
    expect(hull(array(1, 2, point(1)), array(4, 4, point(7)), work, true, on('c'))).toEqual(
      { k: 'arr', safe: true, len: { min: 1, max: 4, exact: true, deps: on('c') }, elem: { ...point(1), hi: 7, exact: false } });
    expect(hull(array(1, 2, point(1)), array(0, 256, undefined, { loose: true }), work, true)).toMatchObject({ len: { loose: true } });
    // An empty array adds no elements, and elements that are not known make the union's unknown.
    expect(hull(array(0, 0), array(3, 3, point(7)), work, true)).toMatchObject({ elem: point(7) });
    expect(hull(array(3, 3, point(7)), array(0, 0), work, true)).toMatchObject({ elem: point(7) });
    expect(hull(array(1, 1), array(3, 3, point(7)), work, true)).not.toHaveProperty('elem');
    expect(hull({ k: 'arr', safe: true }, array(3, 3), work, true)).toEqual({ k: 'arr', safe: true });
  });

  it('joins the fields of two records when they are read, and no others', () => {
    let reads = 0;
    const counted: Rec = { k: 'rec', safe: true, fields: new Map([['a', { force: () => { reads++; return point(1); } }], ['b', known(undefined)]]) };
    const both = hull(counted, record({ a: point(5), b: point(2) }), work, true);
    expect(reads).toBe(0);
    expect(field(both, 'a')).toMatchObject({ lo: 1, hi: 5, exact: false });
    expect([reads, field(both, 'b')]).toEqual([1, undefined]);
    expect(hull(record({ a: point(1) }), record({ b: point(1) }), work, true)).toBeUndefined();
    expect(hull(record({ a: point(1) }), record({ a: point(1), b: point(1) }), work, true)).toBeUndefined();
    expect(hull({ ...record({}), picked: true }, record({}), work, true)).toMatchObject({ picked: true });
  });

  it('reads a field once, however many unions hold it: a chain of `if`s with the same record in both branches', () => {
    for (const value of [point(1), undefined]) {
      let reads = 0, v: Value | undefined = { k: 'rec', safe: true, fields: new Map([['a', { force: () => { reads++; return value; } }]]) };
      for (let i = 0; i < 12; i++) v = hull(v, v, work);
      expect([field(v, 'a'), field(v, 'a')]).toEqual([value, value]);
      // By both sides of the innermost union.
      expect(reads).toBe(2);
    }
  });

  it('reads a field again after an exception, which puts the analysis off', () => {
    let reads = 0;
    const late: Rec = { k: 'rec', safe: true, fields: new Map([['a', { force: () => { if (!reads++) throw new Error('later'); return point(1); } }]]) };
    const both = hull(late, record({ a: point(5) }), work);
    expect(() => field(both, 'a')).toThrow('later');
    expect(field(both, 'a')).toMatchObject({ lo: 1, hi: 5 });
  });

  it('is unknown past 4,000 unions read inside one another, and is known again after that', () => {
    const own = new Work(1_000_000);
    const nested = (levels: number): Value | undefined => { let v: Value | undefined = record({ a: point(1) }); for (let i = 0; i < levels; i++) v = hull(v, record({ a: point(2) }), own, true); return v; };
    expect(field(nested(4000), 'a')).toMatchObject({ lo: 1, hi: 2 });
    expect(field(nested(4001), 'a')).toBeUndefined();
    expect(field(nested(4000), 'a')).toMatchObject({ lo: 1, hi: 2 });
  });

  it('is unknown for values of two kinds, or when one is unknown', () => {
    expect(hull(str(true), str(false), work, true)).toEqual(str(false));
    for (const [a, b] of [[point(1), str(true)], [array(1, 1), record({})], [undefined, point(1)], [point(1), undefined]] as const) expect(hull(a, b, work, true)).toBeUndefined();
  });
});

describe('a value read by an index', () => {
  it('is related to no other by the element it comes from, unless it is one number', () => {
    expect(picked(exact(1, 2, 'a'), work)).toEqual(exact(1, 2, 'a', PICKED));
    expect(picked(point(3), work)).toEqual(point(3));
    expect(picked(array(1, 2), work)).toMatchObject({ len: { min: 1, max: 2, deps: on(PICKED) } });
    expect(picked(record({ a: point(1) }), work)).toMatchObject({ picked: true });
    expect(picked(str(true), work)).toEqual(str(true));
  });

  it('can no longer fail, whatever made it', () => {
    expect(made(num(1, 2))).toEqual(num(1, 2, { safe: true }));
    expect(made(str(false))).toEqual(str(true));
    expect(made({ ...array(1, 2, num(1, 2)), safe: false })).toEqual(array(1, 2, num(1, 2, { safe: true })));
    // A record's fields are made when they are read.
    const r = { ...record({}), safe: false };
    expect([made(r), made(undefined)]).toEqual([r, undefined]);
  });
});

describe('what a host gets', () => {
  it('is the lengths of an array and of the arrays in it', () => {
    expect(toRange(array(1, 2, array(3, 4, array(5, 5, point(1)))))).toEqual({ min: 1, max: 2, element: { min: 3, max: 4, element: { min: 5, max: 5 } } });
    expect([toRange({ k: 'arr', safe: true }), toRange(point(1)), toRange(undefined)]).toEqual([undefined, undefined, undefined]);
  });
});

it('two branches are independent of a condition when neither depends on what it does', () => {
  const c = on('c');
  expect(disjointFrom(exact(1, 2, 'a'), array(1, 2, undefined, { deps: on('b') }), c)).toBe(true);
  expect(disjointFrom(exact(1, 2, 'c'), point(1), c)).toBe(false);
  expect(disjointFrom(point(1), array(1, 2, undefined, { deps: c }), c)).toBe(false);
  expect(disjointFrom(record({}), undefined, c)).toBe(true);
});
