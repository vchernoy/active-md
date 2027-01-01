import type { QuizGroup } from '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import { readSavedAttempt, type SavedAttemptTarget } from '../src/quiz-restore.js';

const source = { line: 1, column: 1 };
const choice = (id: string, correct: boolean) => ({ id, label: id, correct, source });
const target: SavedAttemptTarget = {
  group: {
    id: 'g', seed: 's', conditions: [], source,
    questions: [
      { id: 'n', type: 'number', points: 1, expected: 'a', source },
      { id: 'one', type: 'single', points: 1, choices: [choice('x', true), choice('y', false)], source },
      { id: 'many', type: 'multiple', points: 1, choices: [choice('p', true), choice('q', true)], source },
    ],
  } as unknown as QuizGroup,
  fingerprint: 'v3-1', inputs: ['a', 's'], bounds: { min: 1, size: 5 },
};
const saved = {
  group: 'g', fingerprint: 'v3-1', status: 'started', inputs: [['s', 2], ['a', 1.5]],
  responses: [{ questionId: 'n', type: 'number', text: '12' }, { questionId: 'one', type: 'single', choices: ['y'] }, { questionId: 'many', type: 'multiple', choices: ['q', 'p'] }],
};
const read = (change: object = {}) => readSavedAttempt({ ...saved, ...change }, target);

it('reads an attempt, with its inputs in declaration order', () => {
  const attempt = read();
  if (!attempt || attempt.status === 'idle') throw new Error('not read');
  expect(attempt.status).toBe('started');
  expect([...attempt.snapshot]).toEqual([['a', 1.5], ['s', 2]]);
  expect([...attempt.responses]).toEqual([['n', { text: '12' }], ['one', { choices: ['y'] }], ['many', { choices: ['q', 'p'] }]]);
  expect(read({ status: 'idle', inputs: 'anything' })).toEqual({ status: 'idle' });
  // Unanswered questions may be left out.
  expect(read({ status: 'checked', responses: [] })).toMatchObject({ status: 'checked' });
});

it.each<[string, object]>([
  ['another fingerprint', { fingerprint: 'v3-2' }],
  ['an unknown status', { status: 'done' }],
  ['a missing input', { inputs: [['a', 1]] }],
  ['an unknown input', { inputs: [['a', 1], ['b', 2]] }],
  ['an input given twice', { inputs: [['a', 1], ['a', 1]] }],
  ['a value that is no number', { inputs: [['a', '1'], ['s', 2]] }],
  ['an infinite value', { inputs: [['a', Infinity], ['s', 2]] }],
  ['a seed out of range', { inputs: [['a', 1], ['s', 6]] }],
  ['a seed that is not whole', { inputs: [['a', 1], ['s', 2.5]] }],
  ['responses that are no list', { responses: {} }],
  ['more responses than questions', { responses: Array(4).fill(saved.responses[0]) }],
  ['a question answered twice', { responses: [saved.responses[0], saved.responses[0]] }],
  ['an unknown question', { responses: [{ questionId: 'z', type: 'number', text: '' }] }],
  ['a response of another type', { responses: [{ questionId: 'n', type: 'single', choices: [] }] }],
  ['text too long for an answer', { responses: [{ questionId: 'n', type: 'number', text: 'x'.repeat(1001) }] }],
  ['an unknown choice', { responses: [{ questionId: 'many', type: 'multiple', choices: ['z'] }] }],
  ['a choice given twice', { responses: [{ questionId: 'many', type: 'multiple', choices: ['p', 'p'] }] }],
  ['two choices for a single one', { responses: [{ questionId: 'one', type: 'single', choices: ['x', 'y'] }] }],
])('refuses %s', (_, change) => {
  expect(read(change)).toBeUndefined();
});
