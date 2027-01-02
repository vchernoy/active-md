import { describe, expect, it } from 'vitest';
import { authored, calleeName, callName, fullName, isPlaceholder, ownName, placeholder, shownName } from '../src/internal-names.js';
import type { Expr, ExprOf } from '../src/types.js';

const span = { block: 'calc', start: 7, end: 8, line: 1, column: 8 };

describe('internal names in messages (#869)', () => {
  it.each([
    ['rent', 'rent'],
    ['row.price', 'row.price'],
    ['rates.cost', 'rates.cost'],
    ['@0:inverse', 'inverse'],
    ['@12:conf.hi.a', 'conf.hi.a'],
    ['$price', 'price'],
    ['$parts.net', 'parts.net'],
    ['order::fee', 'order.fee'],
    ['cheap::price', 'cheap.price'],
    ['order::default::price', 'order.price'],
    ['cheap::opts.a', 'cheap.opts.a'],
    ['@sum', 'sum'],
  ])('%s is shown as %s', (name, shown) => {
    expect([authored(name), shownName(name)]).toEqual([shown, shown]);
  });

  it.each([
    ['#param0', '{ … }'],
    ['#pattern3.a', '{ … }'],
    ['#item12', '{ … }'],
    ['@overrides', '{ … }'],
    [placeholder(span), '_'],
    [placeholder({ block: 'module:rates', start: 41 }), '_'],
  ])('%s stands for no name of the author and is shown as %s', (name, shown) => {
    expect([authored(name), shownName(name)]).toEqual([undefined, shown]);
  });

  it.each([
    ['@0:base', 'rates.base'],
    ['@1:conf.hi', 'fees.conf.hi'],
    ['@2:base', 'base'], // no such module: a program that a host made
    ['rates.cost', 'rates.cost'],
    ['cheap::price', 'cheap.price'],
    ['#param0', '{ … }'],
    ['rent', 'rent'],
  ])('%s is %s where the document can have the same name', (name, full) => {
    expect(fullName(name, ['rates', 'fees'])).toBe(full);
  });

  it('needs no module beside another private name of it', () => {
    expect(['@0:worst', '@1:worst', 'rates.worst'].map(beside => fullName('@0:base', ['rates', 'fees'], beside))).toEqual(['base', 'rates.base', 'rates.base']);
    expect(fullName('@0:base')).toBe('base');
  });

  it('names a function or a binding in a message about it alone', () => {
    expect(['order::fee', 'cheap::price', 'cheap::opts.a', '@0:inverse', 'rates.cost', 'f'].map(ownName)).toEqual(['fee', 'price', 'opts.a', 'inverse', 'rates.cost', 'f']);
  });

  it('tells a placeholder from other hidden names and from a name that begins alike', () => {
    expect([placeholder(span), '#param0', 'skip', '_'].map(isPlaceholder)).toEqual([true, false, false, false]);
  });

  it('names a helper as the call does, and any other function by its own name', () => {
    const call = (fn: string, name?: string): Extract<Expr, { kind: 'call' }> =>
      ({ kind: 'call', fn, args: [], span, ...(name && { authored: { name, hidden: 1 } }) });
    expect([call('order::fee', 'cheap.fee'), call('order::fee'), call('@0:inverse'), call('sum')].map(calleeName)).toEqual(['cheap.fee', 'fee', 'inverse', 'sum']);
  });
});

it('a call has the name that was written, an instance of a module its own', () => {
  const call = (fn: string, more: Partial<ExprOf<'call'>> = {}) => callName({ kind: 'call', fn, args: [], span, ...more });
  expect(call('f')).toBe('f');
  expect(call('cheap::@call', { qualifier: 'cheap' })).toBe('cheap');
  expect(call('cheap.fee', { qualifier: 'cheap' })).toBe('cheap.fee');
  expect(call('cheap::fee', { qualifier: 'cheap', authored: { name: 'cheap.fee', hidden: 1 } })).toBe('cheap.fee');
});
