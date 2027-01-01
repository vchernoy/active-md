import { describe as group, expect, it } from 'vitest';
import { describe, endsInNone, literalItems, literalLength } from '../src/expr-facts.js';
import { distance, fieldHint } from '../src/field-hint.js';
import { lineNote, linePlace, type BlockLines } from '../src/line-names.js';
import type { Expr, Span } from '../src/types.js';
import { at, none, num, ref } from './resolving.js';

const field = (of: Expr, name: string): Expr => ({ kind: 'field', of, name, nameSpan: at(0), span: at(0) });
const call = (fn: string): Expr => ({ kind: 'call', fn, args: [], span: at(0) });
const block = (result: Expr): Expr => ({ kind: 'block', defs: [], result, span: at(0) });
const when = (...args: Expr[]): Expr => ({ kind: 'if', args, span: at(0) });
const array = (...items: Expr[]): Expr => ({ kind: 'array', items, span: at(0) });
const loop = (source: Expr, body: Expr, filter?: Expr): Expr => ({ kind: 'for', name: 'x', nameSpan: at(0), source, body, span: at(0), ...(filter ? { filter } : {}) });
const skip: Expr = { kind: 'skip', span: at(0) };
const stored = (name: string, expr?: Expr): Expr => ({ kind: 'arrayRef', name, cell: expr ? { expr } : {}, span: at(0) } as Expr);

group('what an expression’s source shows', () => {
  it('names a path of fields and a call, but not a hidden local or a field of a call', () => {
    expect([ref('a'), field(field(ref('a'), 'b'), 'c'), call('f'), field(call('f'), 'b'), ref('#1'), num(1)].map(describe)).toEqual(['a', 'a.b.c', 'f(…)', undefined, undefined, undefined]);
  });

  it('finds none in the result of a block and the branches of an if, not in conditions or operands', () => {
    expect([none(), block(none()), when(num(1), none(), num(2)), when(num(1), num(2), block(none()))].every(endsInNone)).toBe(true);
    expect([when(none(), num(1), num(2)), array(none()), { kind: 'neg', arg: none(), span: at(0) } as Expr].some(endsInNone)).toBe(false);
  });

  it('knows the length of a literal, of a loop over one and of a stored one', () => {
    const two = array(num(1), num(2));
    expect([two, loop(two, num(0)), stored('xs', two), loop(stored('xs', loop(two, num(0))), num(0))].map(e => literalLength(e))).toEqual([2, 2, 2, 2]);
    expect([array(num(1), skip), loop(two, num(0), num(1)), loop(two, when(num(1), num(0), skip)), ref('xs'), num(1)].map(e => literalLength(e))).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect([ref('xs'), stored('ys')].map(e => literalLength(e, name => (name === 'xs' ? 3 : 4)))).toEqual([3, 4]);
    expect([literalItems(stored('xs', two)), literalItems(array(skip)), literalItems(loop(two, num(0)))]).toEqual([(two as { items: Expr[] }).items, undefined, undefined]);
  });

  it('gives up on a long chain of stored arrays', () => {
    let e = array(num(1));
    for (let i = 0; i < 100; i++) e = stored(`a${i}`, e);
    expect([literalLength(e), literalItems(e)]).toEqual([undefined, undefined]);
  });
});

it('suggests the closest field, the first of two', () => {
  expect([distance('bal', 'bar'), distance('bal', 'balance'), distance('', 'ab')]).toEqual([1, 3, 2]);
  expect(fieldHint(['total', 'bat', 'bar'], 'bal')).toBe('; did you mean "bat"?');
  expect(fieldHint(['balx', 'bal'], 'bal')).toBe('; did you mean "bal"?');
  expect(fieldHint(['total'], 'x')).toBe(';');
});

it('names a line by the document, its block or its module', () => {
  const on = (block: string, line: number): Span => ({ block, start: 0, end: 1, line, column: 1 });
  const lines: BlockLines = Object.assign(new Map([['a', 10]]), { modules: new Map([['m', 'rates']]) });
  expect([linePlace(on('a', 2), on('b', 1), lines), linePlace(on('b', 2), on('b', 1), lines), linePlace(on('b', 2), on('a', 1), lines)]).toEqual(['on line 11', 'on line 2', 'on line 2 of block b']);
  expect([linePlace(on('m', 2), on('a', 1), lines), linePlace(on('m', 2), on('m', 5), lines)]).toEqual(['in module rates', 'on line 2']);
  expect([lineNote(on('a', 2), on('a', 1), lines), lineNote(on('m', 2), on('a', 1), lines), lineNote(on('a', 2), on('a', 1), undefined)]).toEqual([' (line 11)', ' (in module rates)', '']);
});
