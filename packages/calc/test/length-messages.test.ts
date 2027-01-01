import { describe, expect, it } from 'vitest';
import { alwaysOutside, canBeBeforeStart, canBeOutside, emptyArray, neverWhole, show } from '../src/length-messages.js';
import { num, point, type Len } from '../src/length-values.js';
import type { ExprOf } from '../src/types.js';
import { written } from './expression-helpers.js';

const DOC = `input k = 1 in 0..1
xs = [1, 2]
grid = [[1], [2]]
r = { ys: [1, 2], n: 1 }
fn mk(a, b) [a, b]
fn one(a) [a]
`;
const index = (text: string): ExprOf<'index'> => written(`${DOC}v = ${text}`).of('v') as ExprOf<'index'>;
const call = (text: string): ExprOf<'call'> => written(`${DOC}v = ${text}`).of('v') as ExprOf<'call'>;
const len = (min: number, max: number): Len => ({ min, max, exact: true, deps: new Set() });

describe('an expression in a message', () => {
  it.each([
    'k', '2.5', '-k', '-(-k)', '-(k + 1)', '-(k * 2)', 'k - (k - 1)', 'k - 1 - k', 'k * (k + 1)', 'k / (k * 2)', 'xs[k + 1]', 'grid[0][k]', 'r.ys[0]', 'len(xs) - 1', 'sum(one(k))',
  ])('is %s as it is written', text => {
    expect(show(written(`${DOC}v = ${text}`).of('v'))).toBe(text.replace('-(k * 2)', '-k * 2'));
  });

  it('has … for what is long, deep or no simple arithmetic', () => {
    expect(show(index('mk(k, 1)[0]'))).toBe('mk(…)[0]');
    expect(show(index('xs[k % 2]'))).toBe('xs[…]');
    expect(show(index('xs[k + (k + (k + (k + 1)))]'))).toBe('xs[k + (k + (… + (…)))]');
  });
});

describe('the messages of an index', () => {
  it('name the array and its lengths', () => {
    expect(alwaysOutside(index('xs[1]'), len(1, 1), point(1))).toBe('xs[1] is always outside xs: the index is 1, and xs has 1 element (indexes 0 to 0)');
    expect(alwaysOutside(index('xs[k]'), len(2, 3), num(4, 6))).toBe('xs[k] is always outside xs: the index is 4 to 6, and xs has 2 to 3 elements');
    expect(alwaysOutside(index('xs[k]'), len(0, 0), num(4, 6))).toBe('xs[k] is always outside xs, which is always empty');
    expect(canBeOutside(index('xs[k]'), len(0, 3), point(0))).toBe('xs[k] can be outside xs: the index is 0, and xs has 0 to 3 elements');
    expect(canBeBeforeStart(index('xs[len(xs) - 1]'), len(0, 3), 1)).toBe('xs[len(xs) - 1] can be outside xs: xs has 0 to 3 elements, so the index is -1 when xs is empty');
    expect(canBeBeforeStart(index('xs[len(xs) - 2]'), len(0, 3), 2)).toBe('xs[len(xs) - 2] can be outside xs: xs has 0 to 3 elements, so the index is negative when xs has fewer than 2 elements');
  });

  it('say what the index always is, unless it is written there', () => {
    const at = index('xs[k]'), { span } = at, two = { kind: 'num', value: 2, span } as const;
    expect(neverWhole({ ...at, index: { kind: 'num', value: 0.5, span } }, 0.5)).toBe('xs[0.5] never reads an element: an index must be a whole number');
    expect(neverWhole({ ...at, index: { kind: 'bin', op: '/', left: two, right: two, span } }, 0.5)).toBe('xs[2 / 2] never reads an element: an index must be a whole number (it is always 0.5)');
    expect(neverWhole(index('mk(k, 1)[k]'), 0.5)).toBe('the index 0.5 never reads an element: an index must be a whole number');
  });

  it('say "the array" for one with no short text', () => {
    expect(canBeOutside(index('mk(k, 1)[k]'), len(0, 3), num(0, 3))).toBe('this index can be outside the array: the index is 0 to 3, and the array has 0 to 3 elements');
  });
});

describe('the message of an empty array', () => {
  it('shows a guard for an array with a name', () => {
    expect(emptyArray(call('mean(xs)'), false)).toBe('xs can be empty; mean needs at least one element (guard it: if len(xs) == 0 then none else mean(xs))');
    expect(emptyArray(call('max(r.ys)'), false)).toBe('r.ys can be empty; max needs at least one element (guard it: if len(r.ys) == 0 then none else max(r.ys))');
    expect(emptyArray(call('min(one(k))'), false)).toBe('one(k) can be empty; min needs at least one element (name it and test its len first)');
    expect(emptyArray(call('mean(mk(k, 1))'), false)).toBe('the array can be empty; mean needs at least one element (name it and test its len first)');
    expect(emptyArray(call('mean(xs)'), true)).toBe('xs is always empty; mean needs at least one element');
  });
});
