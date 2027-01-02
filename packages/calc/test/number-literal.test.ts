import { describe, expect, it } from 'vitest';
import { readNumber, startsNumber } from '../src/number-literal.js';

/** What is read from the start of `text`: the value or the problem, and the text that is left. */
const read = (text: string) => {
  const number = readNumber(text, 0);
  return ['problem' in number ? number.problem : number.value, text.slice(number.end)];
};

it('starts with a digit, or a point before one', () => {
  expect(['1', '.5', '0x', '1.'].map(text => startsNumber(text, 0))).toEqual([true, true, true, true]);
  expect(['', '.', '..5', '-1', '_1', 'e5', '٣'].map(text => startsNumber(text, 0))).toEqual([false, false, false, false, false, false, false]);
  expect(startsNumber('a.5', 1)).toBe(true);
});

describe('a number', () => {
  it.each([
    ['12', 12], ['007', 7], ['.5', 0.5], ['1.', 1], ['1.25', 1.25], ['1_000_000', 1_000_000], ['1_0.2_5', 10.25],
    ['2e3', 2000], ['2.5E-3', 0.0025], ['1e+2', 100], ['1_0e2', 1000], ['1e-999', 0],
  ])('reads %j', (text, value) => {
    expect(read(text)).toEqual([value, '']);
    expect(read(text + ' + 1')).toEqual([value, ' + 1']);
  });

  it.each([
    ['1..5', 1, '..5'], ['1.5.2', 1.5, '.2'], ['1.5..2', 1.5, '..2'], ['0x1F', 0, 'x1F'], ['2e', 2, 'e'], ['2ex', 2, 'ex'],
    ['2e_1', 2, 'e_1'], ['1e5_0', 100_000, '_0'], ['1e5.5', 100_000, '.5'], ['5м', 5, 'м'],
  ])('ends where %j goes on with something else', (text, value, rest) => {
    expect(read(text)).toEqual([value, rest]);
  });

  it.each(['1_', '1__0', '1_.5', '1._5', '1.5_'])('says that "_" is badly placed in %s', text => {
    expect(read(`${text}+1`)).toEqual([`badly placed "_" in number ${text}`, '+1']);
  });

  it('names the "_" first when a number has two problems', () => {
    expect(read('1__0e999')).toEqual(['badly placed "_" in number 1__0e999', '']);
  });

  it('says that a number is too large or its exponent has no digits', () => {
    expect(read('1e999 ')).toEqual(['invalid number 1e999', ' ']);
    expect(read('1e+x')).toEqual(['invalid number 1e+', 'x']);
    expect(read('9'.repeat(400))).toEqual([`invalid number ${'9'.repeat(400)}`, '']);
  });
});

it('reads from the place that it is given', () => {
  expect(readNumber('a = 42;', 4)).toEqual({ end: 6, value: 42 });
});
