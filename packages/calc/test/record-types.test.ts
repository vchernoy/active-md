import { describe, expect, it } from 'vitest';
import { refine, refineArray, refineType, sameArray, sameShape, whyDifferent } from '../src/shape-match.js';
import { comparisons, copies, elementComparisons, leaves } from '../src/shape-sizes.js';
import { arrayDepth, arrayHoldsRecords, copyUnknown, elementType, isArrayType, holdsUnknown, isUnknown, markUnknown, MAX_ARRAY_DEPTH } from '../src/shapes.js';
import { arrayTypeName, differ, elementsName, fieldTypeName, kindName, lists } from '../src/type-names.js';
import type { ArrayType, Shape } from '../src/types.js';
import { shape } from './resolving.js';

const point = shape({ x: 'number', y: 'number' });
/** `{ a: s, b: s }`, `times` over: twice the fields each time, from shapes that are shared. */
const doubled = (times: number, from: Shape = shape({ a: 'number' })): Shape => {
  let s = from;
  for (let i = 0; i < times; i++) s = shape({ a: s, b: s });
  return s;
};
const nested = (levels: number, inner: ArrayType = 'array'): ArrayType => {
  let t = inner;
  for (let i = 1; i < levels; i++) t = { of: t };
  return t;
};

describe('the types of values', () => {
  it('tells arrays from records and scalars, and gives the type of an element', () => {
    const arrays: ArrayType[] = ['array', 'strings', 'empty', { rows: point }, { of: 'array' }];
    expect(arrays.every(isArrayType)).toBe(true);
    expect([point, 'number', 'string', 'unknown', undefined].some(t => isArrayType(t as never))).toBe(false);
    expect(arrays.map(elementType)).toEqual(['number', 'string', 'unknown', point, 'array']);
  });

  it('measures how arrays nest, and finds records at any level', () => {
    expect([nested(1), nested(3), nested(2, { rows: point })].map(arrayDepth)).toEqual([1, 3, 2]);
    expect([nested(3), nested(3, { rows: point }), 'empty' as const].map(t => arrayHoldsRecords(t))).toEqual([false, true, false]);
    // Past the limit, where an error is reported anyway.
    expect(arrayHoldsRecords(nested(MAX_ARRAY_DEPTH + 5, { rows: point }))).toBe(false);
  });

  it('marks the unknown fields of one shape only, unless they are copied', () => {
    const a = shape({ x: 'number', y: 'number' }), b = shape({ x: 'number', y: 'number' });
    markUnknown(a, 'x');
    expect([isUnknown(a, 'x'), isUnknown(a, 'y'), isUnknown(b, 'x')]).toEqual([true, false, false]);
    copyUnknown(a, b);
    markUnknown(a, 'y');
    expect([isUnknown(b, 'x'), isUnknown(b, 'y')]).toEqual([true, false]);
  });
});

describe('matching types', () => {
  it('says why two records differ, at any depth', () => {
    expect(sameShape(point, shape({ y: 'number', x: 'number' }))).toBeUndefined();
    expect(sameShape(point, shape({ x: 'number' }))).toBe('only one has "y"');
    expect(sameShape(shape({ x: 'number' }), point)).toBe('only one has "y"');
    expect(sameShape(shape({ p: point }), shape({ p: shape({ x: 'string', y: 'number' }) }))).toBe('in "p", "x" is a number in one and a string in the other');
    expect(sameShape(shape({ ps: { rows: point } }), shape({ ps: { rows: shape({ x: 'number' }) } }))).toBe('in the records of "ps", only one has "y"');
    expect(sameShape(shape({ xs: 'array' }), shape({ xs: 'strings' }))).toBe('"xs" is an array of numbers in one and an array of strings in the other');
  });

  it('fits [] in an array of any type, at any level', () => {
    expect(sameArray('empty', { rows: point })).toBeUndefined();
    expect(sameArray({ of: 'empty' }, { of: { of: 'strings' } })).toBeUndefined();
    expect(sameShape(shape({ xs: 'empty' }), shape({ xs: 'array' }))).toBeUndefined();
    expect(sameArray('array', { rows: point })).toBe('numbers and records { x, y }');
    expect(sameArray({ of: 'array' }, { of: 'strings' })).toBe('arrays of numbers and arrays of strings');
  });

  it('gives a [] the type it meets, and keeps a type that has nothing to learn', () => {
    const open = shape({ xs: 'empty', n: 'number' }), known = shape({ xs: { rows: point }, n: 'number' });
    markUnknown(open, 'n');
    const refined = refine(open, known);
    expect(refined).toEqual(known);
    expect(open.get('xs')).toBe('empty');
    expect(refine(known, open)).toBe(known);
    expect(refineArray({ of: 'empty' }, { of: 'array' })).toEqual({ of: 'array' });
    expect(refineArray({ rows: open }, { rows: known })).toEqual({ rows: known });
    expect(refineType('number', 'string')).toBe('number');
  });

  it('takes the type of an unknown field from the other side, and knows one that either knows (#931)', () => {
    const open = shape({ a: 'number', b: 'number', c: 'string' }), other = shape({ a: point, b: 'number', c: 'number' });
    markUnknown(open, 'a');
    markUnknown(open, 'b');
    markUnknown(other, 'b');
    markUnknown(other, 'c');
    expect(sameShape(open, other)).toBeUndefined();
    for (const refined of [refine(open, other), refine(other, open)]) {
      expect(refined).toEqual(shape({ a: point, b: 'number', c: 'string' }));
      expect(['a', 'b', 'c'].map(name => isUnknown(refined, name))).toEqual([false, true, false]);
    }
    // Nothing to learn: the same object, which ends the steps of a loop.
    const partly = shape({ a: point, b: 'number', c: 'string' });
    markUnknown(partly, 'b');
    expect(refine(partly, refine(open, other))).toBe(partly);
    expect(whyDifferent(open, shape({ a: 'string', b: 'string', c: 'number' }))).toBe('"c" is a string in one and a number in the other');
    for (const type of [open, { rows: open }, { of: { rows: open } }, shape({ in: shape({ it: { of: { rows: open } } }) })] as const) expect(holdsUnknown(type)).toBe(true);
    for (const type of ['number', 'unknown', 'empty', { of: 'array' }, { rows: point }, doubled(60, point)] as const) expect(holdsUnknown(type)).toBe(false);
  });

  it('compares and refines shared parts once: 2^60 fields take no time', () => {
    const a = doubled(60, shape({ xs: 'empty' })), b = doubled(60, shape({ xs: 'array' }));
    expect(sameShape(a, b)).toBeUndefined();
    expect(sameShape(refine(a, b), doubled(60, shape({ xs: 'strings' })))).toMatch(/"xs" is an array of numbers in one and an array of strings in the other$/);
  });

  it('compares records with records and arrays with arrays only', () => {
    expect(whyDifferent(point, shape({ x: 'number' }))).toBe('only one has "y"');
    expect(whyDifferent('array', 'strings')).toBe('numbers and strings');
    expect(whyDifferent('number', 'string')).toBeUndefined();
  });
});

describe('the sizes of values', () => {
  it('counts nested fields, and an array field once', () => {
    const s = shape({ p: point, n: 'number', rows: { rows: point } });
    expect(leaves(s)).toBe(4);
    expect(comparisons(shape({ p: point, n: 'number' }))).toBe(4);
    expect(comparisons(shape({ xs: 'array' }))).toBe(1 + 1 + 10_000);
    expect(copies(shape({ p: point, xs: 'array' }))).toBe(4);
  });

  it('has no bound for strings, arrays of arrays and copied records in arrays', () => {
    expect([comparisons(shape({ s: 'string' })), elementComparisons('strings'), elementComparisons({ of: 'array' }), copies(shape({ rows: { rows: point } }))]).toEqual([Infinity, Infinity, Infinity, Infinity]);
    expect([elementComparisons('array'), elementComparisons({ rows: point })]).toEqual([0, 2]);
    expect(comparisons(doubled(60))).toBe(Infinity);
  });
});

describe('the names of types', () => {
  it('names a value and the elements of an array', () => {
    expect((['number', 'string', point, 'array', 'strings', 'empty', { rows: point }, { of: { rows: point } }, { of: 'empty' }] as const).map(fieldTypeName)).toEqual([
      'a number', 'a string', 'a record { x, y }', 'an array of numbers', 'an array of strings', 'an array', 'an array of records { x, y }', 'an array of arrays of records { x, y }', 'an array of arrays',
    ]);
    expect([elementsName({ of: 'array' }), elementsName('empty')]).toEqual(['arrays of numbers', 'anything']);
    expect((['number', 'string', point, 'empty'] as const).map(kindName)).toEqual(['a number', 'a string', 'a record', 'an array']);
  });

  it('stops naming past the nesting limit', () => {
    expect(arrayTypeName(nested(200))).toMatch(/^an array of (arrays of )+arrays$/);
  });

  it('lists the fields of two records only when they differ', () => {
    const other = shape({ x: 'string', y: 'number' });
    expect([differ(point, other), lists(point, other)]).toEqual(['of different types', '']);
    expect([differ(point, shape({ z: 'number' })), lists(point, shape({ z: 'number' }))]).toEqual(['with different fields', ': { x, y } and { z }']);
  });
});
