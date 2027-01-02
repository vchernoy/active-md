import { describe, expect, it } from 'vitest';
import { readString } from '../src/string-literal.js';

describe('a text in quotes', () => {
  it.each([
    ['""', ''], ['"a b"', 'a b'], ['"// }"', '// }'], ['"\\"\\\\"', '"\\'], ['"\\u00e9\\n"', 'é\n'], ['"\\uD83D\\uDE00"', '😀'], ['"😀"', '😀'], ['"\u2028"', '\u2028'],
  ])('reads %s', (text, value) => {
    expect(readString(text, 0)).toEqual({ end: text.length, value });
    expect(readString(`x = ${text} + "b"`, 4)).toEqual({ end: 4 + text.length, value });
  });

  it.each([
    ['"abc', 4], ['"', 1], ['"a\\', 3], ['"a\\"', 4], ['"a\nb"', 2], ['"a\\\nb"', 3], ['"a\r\nb"', 3],
  ])('ends %j at the end of the line when it is not closed', (text, end) => {
    expect(readString(text, 0)).toEqual({ end, problem: 'unterminated string literal' });
  });

  it.each(['"\\x"', '"\\u12"', '"\t"', '"\r"', '"\u0001"', '"\\u{1F600}"'])('refuses the escape or control character in %j', text => {
    expect(readString(text, 0)).toEqual({ end: text.length, problem: 'invalid JSON escape or control character in string literal' });
  });

  it.each(['"\\uD83D"', '"\uD83D"', '"\\uDE00\\uD83D"', '"a\uDE00"'])('refuses half of a character in %j', text => {
    expect(readString(text, 0)).toEqual({ end: text.length, problem: 'unpaired surrogate in string literal' });
  });

  it('names the half of a character first when the text is too long as well', () => {
    expect(readString(`"${'a'.repeat(5000)}\\uD83D"`, 0)).toEqual({ end: 5008, problem: 'unpaired surrogate in string literal' });
  });

  it('counts the bytes of the value, not of what is written', () => {
    const problem = 'string exceeds 4096 UTF-8 bytes';
    expect(readString(`"${'я'.repeat(2048)}"`, 0)).toEqual({ end: 2050, value: 'я'.repeat(2048) });
    expect(readString(`"${'я'.repeat(2048)}a"`, 0)).toEqual({ end: 2051, problem });
    expect(readString(`"${'\\u0061'.repeat(4096)}"`, 0)).toEqual({ end: 4096 * 6 + 2, value: 'a'.repeat(4096) });
    expect(readString(`"${'\\u0061'.repeat(4097)}"`, 0)).toEqual({ end: 4097 * 6 + 2, problem });
  });
});
