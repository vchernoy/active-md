import { expect, it } from 'vitest';
import { createOpenBrackets } from '../src/open-brackets.js';

/** Whether a statement can end after each of these operators. */
const ends = (...ops: string[]): string => {
  const brackets = createOpenBrackets();
  return ops.map(op => { brackets.pass(op); return brackets.canEndStatement() ? 'y' : 'n'; }).join('');
};

it('lets a statement end at the top level and directly inside braces', () => {
  expect(createOpenBrackets().canEndStatement()).toBe(true);
  expect(ends('+', '..', '.')).toBe('yyy');
  expect(ends('{', '}')).toBe('yy');
  expect(ends('(', ')')).toBe('ny');
  expect(ends('[', ']')).toBe('ny');
});

it('goes by the innermost bracket', () => {
  expect(ends('(', '{', '[', ']', '}', ')')).toBe('nynyny');
  expect(ends('[', '[', ']', ']')).toBe('nnny');
});

it('keeps what is open at a closer of another kind, or when nothing is open', () => {
  expect(ends('(', '}', ']', ')')).toBe('nnny');
  expect(ends('{', ')', '(', '}', ')', '}')).toBe('yynnyy');
  expect(ends(')', '(')).toBe('yn');
});
