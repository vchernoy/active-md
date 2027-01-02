import { expect, it } from 'vitest';
import { isName, nameEnd, startsName } from '../src/name-syntax.js';

it.each(['a', '_', '_1', 'a1b', 'цена', 'Ѐ', '\u0481', '\u048A', '\u04FF', 'x_я', 'input', 'constructor'])('%j is a name', text => {
  expect(isName(text)).toBe(true);
});

it.each(['', '1a', 'a b', ' a', 'a ', 'a\n', 'a.b', 'a-b', 'é', 'aé', '\u0482', 'a\u0483', '\u0489', '\u0500', '"a"', 'a//', '😀'])('%j is no name', text => {
  expect(isName(text)).toBe(false);
});

it('tells where a name starts and ends', () => {
  const text = '2 * qty_1+x';
  expect([...text].flatMap((_, i) => (startsName(text, i) ? [i] : []))).toEqual([4, 5, 6, 7, 10]);
  expect(nameEnd(text, 4)).toBe(9);
  expect(nameEnd(text, 10)).toBe(text.length);
  expect(startsName(text, text.length)).toBe(false);
  expect(startsName('\u0482', 0)).toBe(false);
});
