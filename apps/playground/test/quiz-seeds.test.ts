import { expect, it } from 'vitest';
import { seedNames, withoutSeeds } from '../src/quiz-seeds';

const quiz = { groups: [{ seed: 'a' }, {}, { seed: 'b' }, { seed: 'a' }] };

it('names the seeds of every group, each once', () => {
  expect(seedNames(quiz)).toEqual(new Set(['a', 'b']));
  expect(seedNames(undefined)).toEqual(new Set());
});

it('leaves seeds out and keeps the other values in their order', () => {
  const values = new Map([['x', 1], ['a', 2], ['z', 3], ['b', 4]]);
  expect([...withoutSeeds(values, quiz)]).toEqual([['x', 1], ['z', 3]]);
  expect([...withoutSeeds(values, undefined)]).toEqual([...values]);
  expect(values.size).toBe(4);
});
