import { expect, test } from 'vitest';
import { indentedNewline } from '../src/auto-indent';

test.each([
  ['  abc|', '\n  '],
  ['\t  abc|', '\n\t  '],
  ['  ab|cd', '\n  '],
  ['  |  xyz', '\n  '],
  ['   |', '\n   '],
  ['   previous\n|', undefined],
  ['previous\n\t|next', '\n\t'],
  ['|    x', undefined],
  ['no indent|', undefined],
  ['  - a paragraph|', '\n  '],
  ['  previous\n  next|', '\n  '],
])('inherits leading spaces/tabs before the caret: %s', (marked, expected) => {
  const start = marked.indexOf('|');
  expect(indentedNewline(marked.replace('|', ''), start)).toBe(expected);
});
