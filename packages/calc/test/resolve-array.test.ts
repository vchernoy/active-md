import { describe, expect, it } from 'vitest';
import { resolveArray, resolveIndex } from '../src/resolve-array.js';
import { ofType, typeOf } from '../src/resolved.js';
import type { Type } from '../src/shapes.js';
import type { ArrayType, Expr } from '../src/types.js';
import { at, none, num, ref, resolving, shape } from './resolving.js';

const a = shape({ x: 'number' }), b = shape({ y: 'number' });

/** An array literal of names of these types, or of other expressions. */
function literal(...items: (Type | { e: Expr })[]) {
  const types: Record<string, Type> = {};
  const exprs = items.map((item, i): Expr => {
    if (typeof item === 'object' && 'e' in item) return item.e;
    types[`v${i}`] = item;
    return ref(`v${i}`, i);
  });
  const { report, resolve, messages } = resolving(types);
  const result = resolveArray({ kind: 'array', items: exprs, span: at(99) }, resolve, report);
  return { type: typeOf(result), result, messages: messages() };
}

describe('an array literal', () => {
  it('has the type its elements share', () => {
    expect([literal('number', 'number'), literal('string'), literal(a, a), literal('array', 'array'), literal()].map(r => r.type)).toEqual(['array', 'strings', { rows: a }, { of: 'array' }, 'empty']);
    expect([literal('unknown', 'string').type, literal('unknown').result]).toMatchObject(['strings', { t: 'array', open: true }]);
  });

  it('takes the type of a [] from a later element', () => {
    expect(literal('empty', 'array').type).toEqual({ of: 'array' });
    expect(literal(shape({ xs: 'empty' }), shape({ xs: 'array' }), shape({ xs: 'strings' }))).toMatchObject({
      type: { rows: shape({ xs: 'array' }) },
      messages: ['2: every element of an array has the same type: element 1 is a record { xs }, element 3 is a record { xs }; "xs" is an array of numbers in one and an array of strings in the other'],
    });
  });

  it('reports each element that differs from the first and puts a number in its place', () => {
    const r = literal('unknown', 'number', a, 'number', 'strings');
    expect(r.messages).toEqual([
      '2: every element of an array has the same type: element 2 is a number, element 3 is a record { x }',
      '4: every element of an array has the same type: element 2 is a number, element 5 is an array of strings',
    ]);
    expect(r.result).toMatchObject({ t: 'array', expr: { items: [ref('v0', 0), ref('v1', 1), num(0, 2), ref('v3', 3), num(0, 4)] } });
    expect(literal(a, b).messages).toEqual(['1: every element of an array has the same type: element 1 is a record { x }, element 2 is a record { y }; only one has "x"']);
    expect(literal('array', 'strings').messages).toEqual(['1: every element of an array has the same type: element 1 is an array of numbers, element 2 is an array of strings']);
  });

  it('points at the none, first or later', () => {
    expect(literal('array', { e: none(7) }).messages).toEqual(['7: none stands for a missing number, so it can\'t take the place of an array of numbers']);
    expect(literal({ e: none(7) }, 'array').messages).toEqual(['7: none stands for a missing number, so it can\'t take the place of an array']);
  });

  it('stays within the limits on nesting and on fields', () => {
    const deep = (levels: number): ArrayType => (levels === 1 ? 'array' : { of: deep(levels - 1) });
    expect(literal(deep(63)).messages).toEqual([]);
    expect(literal(deep(64))).toMatchObject({ type: 'unknown', messages: ['99: arrays nest at most 64 deep; this one nests 65'] });
    const wide = shape(Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`f${i}`, 'number' as const])));
    expect(literal(wide)).toMatchObject({ type: 'unknown', messages: ['99: the records in this array have 2001 numeric fields in all, nested ones included (limit 2000)'] });
  });
});

describe('an element', () => {
  const read = (type: Type, of: Expr = ref('v', 4)) => {
    const { report, messages } = resolving();
    return { result: resolveIndex({ kind: 'index', of, index: num(1), span: at(9) }, ofType(type, of), num(1), report), messages: messages() };
  };

  it('has the array’s element type, and a name for messages', () => {
    expect(read({ rows: a }).result).toMatchObject({ t: 'record', shape: a, label: 'v[…]' });
    expect(read({ rows: a }, { kind: 'call', fn: 'f', args: [], span: at(4) }).result).not.toHaveProperty('label');
    expect((['array', 'strings', { of: 'array' }, 'empty', 'unknown'] as const).map(t => typeOf(read(t).result))).toEqual(['number', 'string', 'array', 'unknown', 'unknown']);
  });

  it('can’t be read from anything else', () => {
    expect(read(a)).toEqual({ result: { t: 'unknown', expr: num(0, 9) }, messages: ['4: this is a record, not an array; read it by field, such as .x'] });
    expect(read('number').messages).toEqual(['4: "v" is a number, not an array, so it can\'t be indexed']);
    expect(read('string', num(1, 5)).messages).toEqual(['5: this value is a string, not an array, so it can\'t be indexed']);
  });
});
