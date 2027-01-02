import { describe, expect, it } from 'vitest';
import { branchArgs, fieldsOf, literalFields, project, toExpr, unreadLocals, whole, within } from '../src/record-form.js';
import { arrayOf, arrayType, elementOf, ofType, toArray, typeName, typeOf, type Form, type Resolved, type ResolvedRecord } from '../src/resolved.js';
import { markUnknown } from '../src/shapes.js';
import type { Expr, Shape } from '../src/types.js';
import { at, num, ref, shape } from './resolving.js';

const number = (value: number, start = 0): Resolved => ({ t: 'number', expr: num(value, start) });
const literal = (fields: Record<string, Resolved>): Form => ({ k: 'lit', fields: new Map(Object.entries(fields)) });
const record = (s: Shape, form: Form): ResolvedRecord => ({ t: 'record', shape: s, form, span: at(9) });
const point = shape({ x: 'number', y: 'number' });
/** A record with a name of its own. */
const named = (name: string, of: Shape = point): Form => ({ k: 'ref', name, shape: of });
const holder = shape({ x: 'number', xs: 'array', p: point });
const local = (name: string, expr: Expr) => ({ name, nameSpan: at(0), expr, span: at(0) });

describe('resolved values', () => {
  it('keeps a type through an expression that reads it', () => {
    for (const type of ['number', 'string', 'unknown', 'array', 'strings', 'empty', { rows: point }, { of: 'array' }, point] as const) expect(typeOf(ofType(type, ref('v')))).toEqual(type);
    // A written [] is open until something types it; an array of elements with errors isn't.
    expect(arrayType(toArray({ kind: 'array', items: [], span: at(0) }, 'array'))).toBe('empty');
    expect(typeOf({ t: 'array', expr: { kind: 'array', items: [ref('nosuch')], span: at(0) }, open: true })).toBe('array');
  });

  it('makes an array of any element, and reads the element back', () => {
    expect((['number', 'string', point, 'empty', 'unknown'] as const).map(t => typeOf(arrayOf(ref('v'), t)))).toEqual(['array', 'strings', { rows: point }, { of: 'empty' }, 'array']);
    expect(elementOf(toArray(ref('rows'), { rows: point }), ref('at', 3))).toEqual({ t: 'record', shape: point, form: { k: 'expr', expr: ref('at', 3) }, span: at(3) });
  });

  it('names a value and the elements of an array', () => {
    const values = (['number', 'string', 'array', 'strings', { rows: point }, { of: 'array' }, point] as const).map(t => ofType(t, ref('v')));
    expect(values.map(v => typeName(v))).toEqual(['a number', 'a string', 'an array', 'an array of strings', 'an array of records { x, y }', 'an array of arrays of numbers', 'a record { x, y }']);
    expect(values.map(v => typeName(v, true))).toEqual(['numbers', 'strings', 'arrays', 'arrays of strings', 'arrays of records { x, y }', 'arrays of arrays of numbers', 'records { x, y }']);
  });
});

describe('reading a field of a record', () => {
  it('gives the field of a literal, keeping the others for checking on request', () => {
    const form = literal({ x: number(1), y: { t: 'unknown', expr: ref('nosuch', 4) } });
    expect(project(form, 'x', 'number', at(0))).toEqual(number(1));
    expect(project(form, 'x', 'number', at(0), undefined, true)).toEqual({ t: 'number', expr: { kind: 'block', defs: unreadLocals([ref('nosuch', 4)]), result: num(1), span: at(0) } });
    expect(project(literal({ x: number(1) }), 'x', 'number', at(0), undefined, true)).toEqual(number(1));
    expect(unreadLocals([ref('a', 1)], 3)).toEqual([{ name: '#3', nameSpan: at(1), expr: ref('a', 1), span: at(1) }]);
  });

  it('gives a name of its own for a field of a named record, and the stored array of a document', () => {
    const cell = { expr: num(0) };
    const form: Form = { k: 'ref', name: 'r', shape: holder, arrays: name => (name === 'r.xs' ? cell : undefined) };
    expect(project(form, 'x', 'number', at(1))).toEqual({ t: 'number', expr: ref('r.x', 1) });
    expect(project(form, 'xs', 'array', at(1))).toEqual({ t: 'array', expr: { kind: 'arrayRef', name: 'r.xs', cell, span: at(1) } });
    expect(project(named('r', holder), 'xs', 'array', at(1))).toEqual({ t: 'array', expr: ref('r.xs', 1) });
    expect(project(form, 'p', point, at(1))).toMatchObject({ t: 'record', form: named('r.p'), label: 'r.p' });
    expect(project(named('#r', holder), 'p', point, at(1))).not.toHaveProperty('label');
  });

  it('reads through the branches of an if, the locals of a block and a run-time value', () => {
    const branches: Form = { k: 'if', conds: [num(1)], values: [literal({ x: number(2) }), { k: 'expr', expr: ref('f') }] };
    const read: Expr = { kind: 'field', of: ref('f'), name: 'x', nameSpan: at(1), span: at(1) };
    expect(project(branches, 'x', 'number', at(1))).toEqual({ t: 'number', expr: { kind: 'if', args: [num(1), num(2), read], span: at(1) } });
    expect(project({ k: 'if', conds: [num(1)], values: [named('a', holder), named('b', holder)] }, 'p', point, at(1), 'r'))
      .toEqual({ t: 'record', shape: point, form: { k: 'if', conds: [num(1)], values: [named('a.p'), named('b.p')] }, span: at(1), label: 'r.p' });
    const defs = [local('t', num(5))];
    expect(project({ k: 'block', defs, result: literal({ x: number(2) }) }, 'x', 'number', at(1))).toEqual({ t: 'number', expr: { kind: 'block', defs, result: num(2), span: at(1) } });
  });

  it('reads a field that is unknown in a branch at run time, whatever the other branches know of it (#931)', () => {
    // `a` is a name and `c` a literal whose `p` reads a name with an error; `b` knows that `p` is a point.
    const unknownP = shape({ x: 'number', xs: 'array', p: 'number' });
    markUnknown(unknownP, 'p');
    const branches: Form = { k: 'if', conds: [num(1), num(2)], values: [named('a', unknownP), named('b', holder), literal({ p: { t: 'unknown', expr: ref('bad') } })] };
    const p = project(branches, 'p', point, at(1)) as ResolvedRecord;
    expect(p).toMatchObject({ t: 'record', shape: point, form: { k: 'if', values: [{ k: 'expr', expr: ref('a.p', 1) }, named('b.p'), { k: 'expr', expr: ref('bad') }] } });
    const read = (of: Expr): Expr => ({ kind: 'field', of, name: 'x', nameSpan: at(2), span: at(2) });
    expect(project(p.form, 'x', 'number', at(2))).toEqual({ t: 'number', expr: { kind: 'if', args: [num(1), read(ref('a.p', 1)), num(2), ref('b.p.x', 2), read(ref('bad'))], span: at(2) } });
    // As a whole, `a` has its own fields, not the ones that only `b` has.
    const a = toExpr(record(holder, { k: 'if', conds: [num(1)], values: [named('a', unknownP), named('b', holder)] }));
    expect(a).toMatchObject({ args: [num(1), { fields: [{ name: 'x' }, { name: 'xs' }, { name: 'p', expr: ref('a.p', 9) }] }, { fields: [{}, {}, { name: 'p', expr: { kind: 'record' } }] }] });
  });
});

describe('a whole record', () => {
  it('becomes one expression, each part once', () => {
    const inner = record(point, named('p'));
    const r = record(shape({ p: point, n: 'number' }), literal({ p: inner, n: number(3, 7) }));
    const p: Expr = { kind: 'record', span: at(9), fields: [{ name: 'x', nameSpan: at(9), expr: ref('p.x', 9) }, { name: 'y', nameSpan: at(9), expr: ref('p.y', 9) }] };
    expect(whole(r)).toEqual({ kind: 'record', span: at(9), fields: [{ name: 'p', nameSpan: at(9), expr: p }, { name: 'n', nameSpan: at(7), expr: num(3, 7) }] });
    expect(toExpr(record(point, { k: 'if', conds: [num(1)], values: [{ k: 'expr', expr: ref('a') }, { k: 'expr', expr: ref('b') }] }))).toEqual({ kind: 'if', args: [num(1), ref('a'), ref('b')], span: at(9) });
    expect(toExpr(record(point, { k: 'block', defs: [], result: { k: 'expr', expr: ref('a') } }))).toEqual({ kind: 'block', defs: [], result: ref('a'), span: at(9) });
    expect(whole(number(1))).toEqual(num(1));
    expect(branchArgs([num(1), num(2)], [num(3), num(4), num(5)])).toEqual([1, 3, 2, 4, 5].map(n => num(n)));
  });

  it('becomes a name for each leaf, in written order', () => {
    const nested: [string, Shape][] = [];
    const xs = toArray(ref('q'), 'array');
    const r = record(shape({ p: point, s: 'string', xs: 'array' }), literal({ p: record(point, named('p')), s: { t: 'string', expr: ref('s') }, xs }));
    expect(fieldsOf('r', r, nested)).toEqual([['r.p.x', ref('p.x', 9)], ['r.p.y', ref('p.y', 9)], ['r.s', ref('s'), undefined, 'string'], ['r.xs', ref('q'), xs]]);
    expect(nested).toEqual([['r.p', point]]);
  });
});

it('wraps a record around the field that is read, and a number around itself', () => {
  const defs = [local('t', num(5))];
  expect(within(defs, number(1, 2))).toEqual({ t: 'number', expr: { kind: 'block', defs, result: num(1, 2), span: at(2) } });
  expect(within(defs, record(point, named('p')))).toMatchObject({ t: 'record', form: { k: 'block', defs, result: named('p') } });
});

it('finds a field in every literal a record can end in, with the locals it can read', () => {
  const form: Form = { k: 'if', conds: [num(1)], values: [literal({ x: number(1) }), { k: 'block', defs: [local('t', ref('big'))], result: literal({ x: number(2, 3) }) }, literal({ y: number(4) }), named('r')] };
  expect(literalFields(form, 'x')).toEqual([num(1), { kind: 'block', defs: [{ ...local('t', num(0)), scopeOnly: true }], result: num(2, 3), span: at(3) }]);
});
