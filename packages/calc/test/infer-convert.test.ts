import { describe, expect, it } from 'vitest';
import { fromType, toType } from '../src/infer-convert.js';
import { MAX_TYPE_DEPTH, NUM, TooLarge, TypeStore, type Term } from '../src/infer-types.js';
import { isUnknown, markUnknown, type Type } from '../src/records.js';
import type { ArrayType, FieldType, Shape } from '../src/types.js';

const shape = (fields: Record<string, FieldType>): Shape => new Map(Object.entries(fields));

describe('resolver types in inference', () => {
  it.each<[string, Type]>([
    ['a number', 'number'], ['a string', 'string'], ['an array of numbers', 'array'], ['an array of strings', 'strings'], ['an empty array', 'empty'],
    ['an array of records', { rows: shape({ a: 'number', b: 'string' }) }], ['an array of arrays', { of: { of: 'strings' } }], ['an array of empty arrays', { of: 'empty' }],
    ['a record', shape({ a: 'number', b: shape({ c: 'array', d: { rows: shape({ e: 'number' }) } }), f: 'strings' })],
  ])('%s comes back as it was', (_, type) => {
    const store = new TypeStore();
    expect(toType(store, fromType(store, type))).toEqual(type);
  });

  it('leaves an unknown type open, without more reports', () => {
    const store = new TypeStore();
    const t = fromType(store, 'unknown');
    expect(store.isLoose(t)).toBe(true);
    expect(toType(store, t)).toBe('unknown');
  });

  it('keeps an unknown field of a record unknown', () => {
    const store = new TypeStore();
    const from = new Map<string, FieldType>([['a', 'number'], ['b', 'number']]);
    markUnknown(from, 'b');
    const t = fromType(store, from) as Extract<Term, { k: 'rec' }>;
    expect(store.isLoose(t.fields.get('b')!)).toBe(true);
    const back = toType(store, t) as Shape;
    expect([isUnknown(back, 'a'), isUnknown(back, 'b')]).toEqual([false, true]);
  });

  it('gives an open element the fields that are read from it, each unknown', () => {
    const store = new TypeStore();
    const of = store.fresh();
    store.needsOf(of).set('a', NUM).set('b', { k: 'arr', of: NUM });
    const type = toType(store, { k: 'arr', of }) as { rows: Shape };
    expect(type).toEqual({ rows: shape({ a: 'number', b: 'array' }) });
    expect([isUnknown(type.rows, 'a'), isUnknown(type.rows, 'b')]).toEqual([true, false]);
  });

  it('gives up past the depth limit, both ways', () => {
    const store = new TypeStore();
    let type: ArrayType = 'array';
    let t: Term = NUM;
    for (let i = 0; i <= MAX_TYPE_DEPTH + 1; i++) { type = { of: type }; t = { k: 'arr', of: t }; }
    expect(() => fromType(store, type)).toThrow(TooLarge);
    expect(() => toType(store, t)).toThrow(TooLarge);
  });
});
