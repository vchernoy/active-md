import { describe, expect, it } from 'vitest';
import { fieldsOf } from '../src/record-form.js';
import { resolveField, resolveRecord } from '../src/resolve-record.js';
import { resolveWith } from '../src/resolve-with.js';
import { ofType, typeOf, type Resolved, type ResolvedRecord } from '../src/resolved.js';
import { isUnknown, type Type } from '../src/shapes.js';
import type { Expr } from '../src/types.js';
import { at, num, ref, resolving, shape } from './resolving.js';

const point = shape({ x: 'number', y: 'number' });
const literal = (fields: Record<string, Expr>, start = 0): Extract<Expr, { kind: 'record' }> =>
  ({ kind: 'record', fields: Object.entries(fields).map(([name, expr], i) => ({ name, nameSpan: at(start + 10 + i), expr })), span: at(start) });

describe('a record literal', () => {
  it('has the types of its fields, and remembers the unknown ones', () => {
    const { report, resolve } = resolving({ s: 'string', xs: 'array', p: point });
    const r = resolveRecord(literal({ n: num(1), s: ref('s'), xs: ref('xs'), p: ref('p'), q: ref('nosuch') }), resolve, report);
    const type = typeOf(r);
    expect(type).toEqual(shape({ n: 'number', s: 'string', xs: 'array', p: point, q: 'number' }));
    expect(['n', 'q'].map(name => isUnknown(type as typeof point, name))).toEqual([false, true]);
  });

  it('has a limited number of fields', () => {
    const { report, resolve, messages } = resolving({ big: shape(Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`f${i}`, 'number' as const]))) });
    expect(typeOf(resolveRecord(literal({ a: ref('big') }), resolve, report))).not.toBe('unknown');
    expect(resolveRecord(literal({ a: ref('big'), b: num(1) }, 3), resolve, report)).toEqual({ t: 'unknown', expr: num(0, 3) });
    expect(messages()).toEqual(['3: this record has 2001 numeric fields in all, nested ones included (limit 2000)']);
  });
});

describe('a field', () => {
  const read = (of: Resolved, name = 'z', source: Expr = ref('v', 4)) => {
    const { report, messages } = resolving();
    return { result: resolveField({ kind: 'field', of: source, name, nameSpan: at(6), span: at(5) }, of, report), messages: messages() };
  };
  const value = (type: Type) => ofType(type, ref('v', 4));

  it('is unknown when its expression has an error', () => {
    const { report, resolve } = resolving();
    const r = resolveRecord(literal({ a: ref('nosuch') }), resolve, report);
    expect(read(r, 'a')).toMatchObject({ result: { t: 'unknown', expr: ref('nosuch') }, messages: [] });
    expect(read(value('unknown')).result).toMatchObject({ t: 'unknown', expr: { kind: 'field', of: ref('v', 4) } });
  });

  it('must be one the record has', () => {
    expect(read({ t: 'record', shape: point, form: { k: 'ref', name: 'v', shape: point }, span: at(4), label: 'v' })).toEqual({ result: { t: 'unknown', expr: num(0, 5) }, messages: ['6: "v" has no field "z"; did you mean "x"? It has x, y'] });
    expect(read(value(point), 'total').messages).toEqual(['6: the record has no field "total"; It has x, y']);
  });

  it('can’t be read from an array, a number or a string', () => {
    expect(read(value({ rows: point })).messages).toEqual(['4: "v" is an array of records, not a record; read one element, v[i].z, or a column, for r in v do r.z']);
    expect(read(value({ rows: point }), 'z', num(1, 7)).messages).toEqual(['7: this is an array of records, not a record; read one element, rows[i].z, or a column, for r in rows do r.z']);
    expect(read(value({ of: 'array' })).messages).toEqual(['4: "v" is an array of arrays of numbers, not a record, so it has no field "z"']);
    expect(read(value('strings')).messages).toEqual(['4: "v" is an array, not a record, so it has no field "z"']);
    expect(read(value('string'), 'z', num(1, 7)).messages).toEqual(['7: this value is a string, not a record, so it has no field "z"']);
  });
});

describe('with', () => {
  function derive(base: Expr, rec: Expr, add = false, types: Record<string, Type> = {}) {
    const { report, resolve: plain, messages } = resolving({ p: point, ...types });
    const resolve = (e: Expr): Resolved => (e.kind === 'record' ? resolveRecord(e, resolve, report) : plain(e));
    const result = resolveWith({ kind: 'with', base, rec, add, opSpan: at(1), span: at(9) }, resolve(base), resolve(rec), report);
    const field = (name: string) => { const r = resolveField({ kind: 'field', of: base, name, nameSpan: at(0), span: at(0) }, result, resolving().report); return (r as { expr: Expr }).expr; };
    return { result, type: typeOf(result), messages: messages(), field };
  }

  it('takes a field from the right side, otherwise from the base', () => {
    const r = derive(ref('p'), literal({ y: num(7) }));
    expect([r.type, r.messages]).toEqual([point, []]);
    expect(r.field('y')).toMatchObject({ kind: 'block', defs: [{ expr: { kind: 'field', of: ref('p'), name: 'x' } }], result: num(7) });
    expect(derive(ref('p'), literal({ z: num(1) }), true).type).toEqual(shape({ x: 'number', y: 'number', z: 'number' }));
    expect(derive(literal({ xs: ref('none') }), literal({ xs: ref('xs') }), false, { none: 'empty', xs: 'array' }).type).toEqual(shape({ xs: 'array' }));
  });

  it('keeps what it replaces in a literal for checking, once', () => {
    const r = derive(literal({ a: ref('nosuch', 3), b: num(2) }), literal({ a: num(5) }));
    expect(r.field('a')).toMatchObject({ result: { kind: 'block', defs: [{ name: '#0', expr: ref('nosuch', 3) }], result: num(5) } });
  });

  it('numbers what it keeps through all the fields, so no two kept values have one name', () => {
    const r = derive(literal({ a: ref('first', 3), b: ref('second', 4), c: num(1) }), literal({ a: num(5), b: num(6) }));
    const kept = fieldsOf('r', r.result as ResolvedRecord).map(([name, expr]) => [name, expr.kind === 'block' ? expr.defs.map(d => [d.name, d.expr]) : []]);
    expect(kept).toEqual([['r.a', [['#0', ref('first', 3)]]], ['r.b', [['#1', ref('second', 4)]]], ['r.c', []]]);
  });

  it('keeps a replaced record around the first field of the new one only', () => {
    const r = derive(literal({ a: ref('p', 3) }), literal({ a: literal({ x: num(1), y: num(2) }) }));
    const values = fieldsOf('r', r.result as ResolvedRecord).map(([name, expr]) => [name, expr.kind === 'block' ? [expr.defs.length, expr.result] : expr]);
    expect(values).toEqual([['r.a.x', [1, num(1)]], ['r.a.y', num(2)]]);
  });

  it('keeps unknown fields of both sides unknown', () => {
    const r = derive(literal({ a: ref('nosuch') }), literal({ b: num(1), c: ref('nosuch') }), true);
    expect(['a', 'b', 'c'].map(name => isUnknown(r.type as typeof point, name))).toEqual([true, false, true]);
  });

  it('needs two records, and the right fields', () => {
    const problem = (base: Expr, rec: Expr, add = false, types: Record<string, Type> = {}) => { const r = derive(base, rec, add, types); expect(r.type).toBe('unknown'); return r.messages; };
    expect(problem(ref('xs', 2), literal({}), false, { xs: 'array' })).toEqual(['2: with works on records; this is an array']);
    expect(problem(ref('p'), num(1, 3), true)).toEqual(['3: this value is a number, not a record; with new needs a record on each side']);
    expect(problem(ref('p'), literal({ xx: num(1) }))).toEqual(['10: the record has no field "xx"; did you mean "x"? Use with new to add a field']);
    expect(problem(ref('p'), literal({ x: num(1) }), true)).toEqual(['10: the record already has "x"; use with to replace it']);
    expect(problem(ref('nosuch'), literal({ x: num(1) }))).toEqual([]);
  });

  it('can’t change the type of a field', () => {
    const problem = (from: Type, to: Type) => derive(literal({ v: ref('from') }), literal({ v: ref('to') }), false, { from, to }).messages.map(m => m.replace('10: with can\'t change the type of "v": ', ''));
    expect(problem('number', 'string')).toEqual(['it is a number, and the new value is a string']);
    expect(problem('array', 'strings')).toEqual(['it is an array of numbers, and the new value is an array of strings']);
    expect(problem(point, shape({ x: 'number' }))).toEqual(['the records { x, y } and { x } differ: only one has "y"']);
    expect(problem({ rows: point }, { rows: shape({ x: 'number' }) })).toEqual(['the arrays of records { x, y } and { x } differ: only one has "y"']);
  });
});
