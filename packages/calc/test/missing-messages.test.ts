import { describe, expect, it } from 'vitest';
import { callName, clip, firstPath, nameOf } from '../src/missing-messages.js';
import { MISSING, PRESENT, UNSURE } from '../src/missing-values.js';
import type { Expr, ExprOf } from '../src/types.js';
import { parts } from './missing-parts.js';
import { at, none, num, ref } from './resolving.js';

const field = (of: Expr, name: string, start = 0): Expr => ({ kind: 'field', of, name, nameSpan: at(start), span: at(start) });
const index = (of: Expr): Expr => ({ kind: 'index', of, index: num(0), span: at(0) });

describe('what messages call an expression', () => {
  it('is its name, with the fields and elements read from it', () => {
    expect(nameOf(ref('x'))).toBe('x');
    expect(nameOf({ kind: 'arrayRef', name: 'xs', cell: {}, span: at(0) })).toBe('xs');
    expect(nameOf(field(index(field(ref('r'), 'rows')), 'a'))).toBe('r.rows[…].a');
  });

  it('is the name of a record for the record of its fields that reading the name gives', () => {
    const span = at(4);
    const read = (name: string): Expr => ({ kind: 'ref', name, span });
    const record = (fields: [string, Expr][]): Expr => ({ kind: 'record', fields: fields.map(([name, expr]) => ({ name, nameSpan: span, expr })), span });
    expect(nameOf(record([['a', read('r.a')], ['b', read('r.b')]]))).toBe('r');
    expect(nameOf(record([['a', record([['c', read('r.a.c')]])]]))).toBe('r');
    // One that is written out isn't, even when its field is read from another.
    expect(nameOf(record([['a', ref('r.a', 9)]]))).toBeUndefined();
    expect(nameOf(record([['a', read('x')]]))).toBeUndefined();
  });

  it('is nothing when nobody wrote a name', () => {
    expect([none(), num(1), ref('#param0'), field(num(1), 'a'), index(ref('#skip:b:3'))].map(nameOf)).toEqual(Array(5).fill(undefined));
  });

  it('is cut after 79 characters', () => {
    expect(clip('a'.repeat(80))).toBe('a'.repeat(80));
    expect(clip('a'.repeat(81))).toBe(`${'a'.repeat(79)}…`);
  });
});

it('a call has the name that was written, an instance of a module its own', () => {
  const call = (fn: string, more: Partial<ExprOf<'call'>> = {}) => callName({ kind: 'call', fn, args: [], span: at(0), ...more });
  expect(call('f')).toBe('f');
  expect(call('cheap::@call', { qualifier: 'cheap' })).toBe('cheap');
  expect(call('cheap.fee', { qualifier: 'cheap' })).toBe('cheap.fee');
  expect(call('cheap::fee', { qualifier: 'cheap', authored: { name: 'cheap.fee', hidden: 1 } })).toBe('cheap.fee');
});

it('the first place that can be missing is a path from the value', () => {
  const { values } = parts();
  const v = values.recordOf(new Map([['p', PRESENT], ['a', values.arrayOf(values.recordOf(new Map([['b', MISSING]])))], ['c', MISSING]]));
  expect([firstPath(MISSING), firstPath(UNSURE), firstPath(values.arrayOf(MISSING)), firstPath(v)]).toEqual(['', '', '[…]', '.a[…].b']);
});
