import { describe, expect, it } from 'vitest';
import { arithmetic, binary, negated } from '../src/arithmetic.js';
import { MAX_ARRAY_LENGTH } from '../src/builtins.js';
import type { ExprOf } from '../src/types.js';
import { array, isArray, isNone, isSkipped, items, maybe, NONE, num, numbers, SKIPPED, type Value } from '../src/values.js';
import { failure, span } from './evaluating.js';
import { num as literal, ref } from './resolving.js';

const at = ref('x');
const list: Value = { items: [1, 2] }, record: Value = { names: () => ['a'], cell: () => undefined };
const all: Value[] = [0, 2.5, NONE, '', 'a', list, record];
/** One of each kind that is no number. */
const others: Value[] = [NONE, 'a', list, record];

describe('the kinds of values', () => {
  it('are told apart', () => {
    expect(all.map(v => [isNone(v), isArray(v), isSkipped(v)])).toEqual(all.map(v => [v === NONE, v === list, false]));
    expect(isSkipped(SKIPPED)).toBe(true);
    // An empty array of the document is no element that was left out.
    expect(isSkipped({ items: [] })).toBe(false);
  });

  it('a number: anything else is an error that says what it is', () => {
    expect([num(0, at), maybe(3, at), maybe(NONE, at)]).toEqual([0, 3, NONE]);
    expect(others.map(v => failure(() => num(v, at)))).toEqual([
      'this number is missing', 'this is a string, not a number', 'this is an array; use sum(…), len(…), mean(…), min(…) or max(…)', 'this is a record; use one of its fields',
    ]);
    expect(failure(() => maybe('a', at))).toBe('this is a string, not a number');
  });

  it('an array, and an array of numbers', () => {
    expect(items(list, at)).toBe(list.items);
    expect(failure(() => items(record, at))).toBe('this is not an array');
    expect(numbers([1, 2], at)).toEqual([1, 2]);
    expect(others.map(v => failure(() => numbers([1, v], at)))).toEqual([
      expect.stringMatching(/^an element of this array is missing/), 'this array holds strings, not numbers', expect.stringMatching(/^this array holds arrays/), expect.stringMatching(/^this array holds records/),
    ]);
  });

  it('a new array has a greatest length', () => {
    expect(array(Array<number>(MAX_ARRAY_LENGTH).fill(1), at).items).toHaveLength(MAX_ARRAY_LENGTH);
    expect(failure(() => array(Array<number>(MAX_ARRAY_LENGTH + 1).fill(1), at))).toBe('the array would have 10001 elements (limit 10000)');
  });
});

describe('arithmetic', () => {
  const op = (name: string): ExprOf<'bin'> => ({ kind: 'bin', op: name as '+', left: literal(1), right: literal(2, 7), span });
  it('gives numbers, and 1 or 0 for a comparison', () => {
    expect(['+', '-', '*', '/', '%', '^', '<', '<=', '>', '>=', '==', '!=', 'and', 'or'].map(name => binary(op(name), 7, 2))).toEqual([9, 5, 14, 3.5, 1, 49, 0, 0, 1, 1, 0, 1, 1, 1]);
    expect([negated(2), negated(NONE)]).toEqual([-2, NONE]);
  });

  it('has an error where there is no finite number', () => {
    expect([['/', 1, 0], ['%', 1, 0], ['^', -8, .5], ['*', 1e200, 1e200], ['in', 1, 2]].map(([name, a, b]) => failure(() => binary(op(name as string), a as number, b as number)))).toEqual([
      'division by zero', 'remainder of division by zero', 'a negative number to a fractional power', 'result is not a finite number', 'in needs an array on the right',
    ]);
  });

  it('is missing with a missing side, but a division by zero is an error whatever is divided', () => {
    expect([arithmetic(op('+'), NONE, 1), arithmetic(op('/'), 1, NONE), arithmetic(op('*'), NONE, 0), arithmetic(op('/'), NONE, 2)]).toEqual([NONE, NONE, NONE, NONE]);
    expect([failure(() => arithmetic(op('/'), NONE, 0)), failure(() => arithmetic(op('%'), NONE, 0))]).toEqual(['division by zero', 'remainder of division by zero']);
  });
});
