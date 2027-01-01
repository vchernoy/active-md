import { describe, expect, it } from 'vitest';
import { authored, calleeName, isPlaceholder, placeholder, shownName } from '../src/internal-names.js';
import type { Expr } from '../src/types.js';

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
    ['order::fee', 'fee'],
    ['cheap::price', 'price'],
    ['order::default::price', 'price'],
    ['cheap::opts.a', 'opts.a'],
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

  it('tells a placeholder from other hidden names and from a name that begins alike', () => {
    expect([placeholder(span), '#param0', 'skip', '_'].map(isPlaceholder)).toEqual([true, false, false, false]);
  });

  it('names a helper as the call does, and any other function by its own name', () => {
    const call = (fn: string, name?: string): Extract<Expr, { kind: 'call' }> =>
      ({ kind: 'call', fn, args: [], span, ...(name && { authored: { name, hidden: 1 } }) });
    expect([call('order::fee', 'cheap.fee'), call('order::fee'), call('@0:inverse'), call('sum')].map(calleeName)).toEqual(['cheap.fee', 'fee', 'inverse', 'sum']);
  });
});
