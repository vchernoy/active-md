import { expect, it } from 'vitest';
import { readOperator, unexpectedCharacter } from '../src/symbols.js';

it('reads the longest operator at a place', () => {
  const at = (text: string) => readOperator(`a${text}`, 1);
  expect(['??', '==', '!=', '<=', '>=', '..'].map(op => at(op))).toEqual(['??', '==', '!=', '<=', '>=', '..'].map(value => ({ end: 3, value })));
  for (const op of '<>(){}[]:,=+-*/%^') expect(at(op + ' ')).toEqual({ end: 2, value: op });
  expect(at('===')).toEqual({ end: 3, value: '==' });
  expect(at('...')).toEqual({ end: 3, value: '..' });
  expect(at('=>')).toEqual({ end: 2, value: '=' });
});

it('gives the usual operators for × and ÷', () => {
  expect(readOperator('×', 0)).toEqual({ end: 1, value: '*' });
  expect(readOperator('÷2', 0)).toEqual({ end: 1, value: '/' });
});

it('finds no operator in other text', () => {
  for (const text of ['', '.', '?', '!', ';', '&', 'a', '1', '"', ' ', '\n', '≤']) expect(readOperator(text, 0)).toBeUndefined();
  expect(readOperator('+', 1)).toBeUndefined();
});

it('names an unexpected character whole, with what to write for one that looks like an operator', () => {
  expect(unexpectedCharacter('a & b', 2)).toEqual({ end: 3, problem: 'unexpected character "&"' });
  expect(unexpectedCharacter('😀!', 0)).toEqual({ end: 2, problem: 'unexpected character "😀"' });
  expect(unexpectedCharacter('\uD83D!', 0)).toEqual({ end: 1, problem: 'unexpected character "\uD83D"' });
  expect(unexpectedCharacter('≤', 0)).toEqual({ end: 1, problem: 'unexpected character "≤"; use "<="' });
  expect(unexpectedCharacter('–', 0)).toEqual({ end: 1, problem: 'unexpected character "–"; use "-" (a plain hyphen-minus)' });
  expect(unexpectedCharacter('’', 0)).toEqual({ end: 1, problem: 'unexpected character "’"; use straight double quotes "…"' });
});
