import { expect, it } from 'vitest';
import { unchanged } from '../src/simplify-unchanged.js';
import type { Expr, ExprOf, Span, UserFunction } from '../src/types.js';

const span: Span = { block: 'b', start: 0, end: 0, line: 1, column: 1 };
const ref: Expr = { kind: 'ref', name: 'k', span };
const array = (...items: Expr[]): Expr => ({ kind: 'array', items, span });
const fn: UserFunction = { name: 'f', params: ['x'], binders: ['x'], paramSpans: [span], body: ref, span, free: new Set(['k']), depth: 1 };
const call: ExprOf<'call'> = { kind: 'call', fn: 'f', args: [ref], target: fn, span };
const read: ExprOf<'arrayRef'> = { kind: 'arrayRef', name: 'a', cell: { expr: array(ref) }, span };

it('sees through copies of an expression and of what is inside it', () => {
  expect(unchanged(array(ref, call, read), array({ ...ref }, { ...call, args: [{ ...ref }] }, { ...read, cell: { ...read.cell } }))).toBe(true);
});

it.each<[string, Expr, Expr]>([
  ['another value', { kind: 'num', value: 1, span }, { kind: 'num', value: 2, span }],
  ['another kind', ref, { kind: 'num', value: 2, span }],
  ['a part less', array(ref, ref), array(ref)],
  ['other steps', ref, { ...ref, steps: 1 }],
  ['another array, whatever it has', read, { ...read, cell: { expr: array(ref) } }],
  ['another function, whatever it has', call, { ...call, target: { ...fn } }],
])('sees %s', (_, before, after) => {
  expect([unchanged(array(before), array(after)), unchanged(array(after), array(before))]).toEqual([false, false]);
});
