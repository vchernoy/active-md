import { parse } from '@vchernoy/calc';
import { expect, it } from 'vitest';
import { inputsRead, isStale, takeSnapshot } from '../src/quiz-snapshot.js';

it('finds the inputs behind definitions, in declaration order', () => {
  const program = parse([{ id: 'c', text: 'input a = 1\ninput b = 2\ninput c = 3\nsum = b + a\ntwice = 2 * sum\nother = c' }]);
  expect(inputsRead(program, ['twice'])).toEqual(['a', 'b']);
  expect(inputsRead(program, ['other', 'b'])).toEqual(['b', 'c']);
  expect(inputsRead(program, [])).toEqual([]);
});

it('takes the current values with a new seed, or nothing when the draw fails', () => {
  const values = new Map([['a', 1], ['seed', 5], ['unread', 9]]);
  expect([...takeSnapshot(['a', 'seed'], values, 'seed', () => 8)!]).toEqual([['a', 1], ['seed', 8]]);
  expect(takeSnapshot(['a', 'seed'], values, 'seed', () => undefined)).toBeUndefined();
  expect(takeSnapshot(['a', 'gone'], values, undefined, () => 8)).toBeUndefined();
});

it('is stale when an input it holds has another value, whatever the seed', () => {
  const snapshot = new Map([['a', 1], ['seed', 5]]);
  expect(isStale(snapshot, new Map([['a', 1], ['seed', 6], ['b', 2]]), 'seed')).toBe(false);
  expect(isStale(snapshot, new Map([['a', 2], ['seed', 5]]), 'seed')).toBe(true);
});
