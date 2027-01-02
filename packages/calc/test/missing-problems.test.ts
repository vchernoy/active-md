import { expect, it } from 'vitest';
import { Problems } from '../src/missing-problems.js';
import { at } from './resolving.js';

it('are listed in the order they were found, the first at each place', () => {
  const problems = new Problems();
  problems.report(at(7), 'x can be missing');
  problems.report(at(3), 'y can be missing');
  problems.report(at(7), 'z can be missing');
  problems.report({ ...at(7), block: 'other' }, 'x can be missing');
  expect(problems.diagnostics()).toEqual([
    { severity: 'error', span: at(7), message: 'x can be missing' },
    { severity: 'error', span: at(3), message: 'y can be missing' },
    { severity: 'error', span: { ...at(7), block: 'other' }, message: 'x can be missing' },
  ]);
});

it('say which functions of a call they are in: the first and the last', () => {
  const message = (...through: string[]) => { const problems = new Problems(); problems.report(at(0), 'x can be missing', through); return problems.diagnostics()[0]!.message; };
  expect(message('f')).toBe('in f(…): x can be missing');
  expect(message('f', 'g')).toBe('in f(…), through g(…): x can be missing');
  expect(message('f', 'g', 'h')).toBe('in f(…), through h(…): x can be missing');
});

it('are compared by place with those found before', () => {
  const own = new Problems(), all = new Problems();
  own.report(at(1), 'its own');
  for (const start of [1, 5, 2]) all.report(at(start), `at ${start}`, ['f']);
  expect(all.firstOutside(own.places())).toEqual({ span: at(5), text: 'at 5', through: ['f'] });
  expect(all.firstOutside(all.places())).toBeUndefined();
  expect(all.firstOutside(new Set())?.text).toBe('at 1');
  // The places are those of now.
  const before = own.places();
  own.report(at(5), 'another');
  expect(all.firstOutside(before)?.text).toBe('at 5');
});
