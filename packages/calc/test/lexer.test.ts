import { describe, expect, it } from 'vitest';
import { tokenize } from '../src/lexer.js';

/** Each token as it is called for short, without the end of the text. */
const short = (text: string): string[] => tokenize('b', text).slice(0, -1).map(t => (t.t === 'bad' ? `bad: ${t.message}` : 'value' in t ? `${t.t} ${t.value}` : t.t));
/** The source of each token, with the line and column where it starts. */
const places = (text: string): string[] => tokenize('b', text).map(({ span: s }) => `${s.line}:${s.column} ${text.slice(s.start, s.end)}`);

it('reads every kind of token', () => {
  expect(short('a = 1.5 + f(x)\ns = "t"; § // end')).toEqual([
    'name a', 'op =', 'num 1.5', 'op +', 'name f', 'op (', 'name x', 'op )', 'nl', 'name s', 'op =', 'str t', 'sep ;', 'bad: unexpected character "§"',
  ]);
  expect(tokenize('b', 'x')).toEqual([
    { t: 'name', value: 'x', span: { block: 'b', start: 0, end: 1, line: 1, column: 1 } },
    { t: 'eof', span: { block: 'b', start: 1, end: 1, line: 1, column: 2 } },
  ]);
});

describe('places', () => {
  it('counts lines at each newline, and columns in UTF-16 units from there', () => {
    expect(places('a\n\n  b = "😀" c')).toEqual(['1:1 a', '1:2 \n', '2:1 \n', '3:3 b', '3:5 =', '3:7 "😀"', '3:12 c', '3:13 ']);
  });

  it('reads the return of a Windows line as a space, and a tab as one column', () => {
    expect(places('a\r\n\tb\r')).toEqual(['1:1 a', '1:3 \n', '2:2 b', '2:4 ']);
  });

  it('counts newlines that end no statement too', () => {
    expect(places('(\n1\n)')).toEqual(['1:1 (', '2:1 1', '3:1 )', '3:2 ']);
  });

  it('covers a whole problem', () => {
    expect(places('"a\n1__2 😀')).toEqual(['1:1 "a', '1:3 \n', '2:1 1__2', '2:6 😀', '2:8 ']);
  });
});

describe('spaces and comments', () => {
  it('reads nothing in them', () => {
    expect(short('')).toEqual([]);
    expect(short(' \t\r')).toEqual([]);
    expect(short('// a ( "')).toEqual([]);
    expect(short('a // b\nc')).toEqual(['name a', 'nl', 'name c']);
    expect(short('a / b')).toEqual(['name a', 'op /', 'name b']);
  });

  it('puts the end after a comment in the last line', () => {
    expect(places('a\n// b')).toEqual(['1:1 a', '1:2 \n', '2:5 ']);
  });
});

describe('the ends of statements', () => {
  it('ends one at a newline and ";" outside of brackets and directly inside braces', () => {
    expect(short('a;\nb')).toEqual(['name a', 'sep ;', 'nl', 'name b']);
    expect(short('({ a;\nb })')).toEqual(['op (', 'op {', 'name a', 'sep ;', 'nl', 'name b', 'op }', 'op )']);
  });

  it('reads a newline as a space and ";" as a problem inside ( ) and [ ]', () => {
    for (const [open, close] of ['()', '[]']) {
      expect(short(`{${open}\n;${close};`)).toEqual(['op {', `op ${open}`, 'bad: unexpected character ";"', `op ${close}`, 'sep ;']);
    }
  });
});

describe('a point', () => {
  it('reads a field right after a name and a closer', () => {
    for (const before of ['a', ')', ']', '}']) expect(short(`${before}.b`).slice(1)).toEqual(['op .', 'name b']);
  });

  it('needs a name after it there, also where a number could start', () => {
    for (const text of ['a.', 'a. b', 'a.\nb', 'a.(']) expect(short(text)[1]).toBe('bad: expected a field name after "."');
    expect(short('a.5')).toEqual(['name a', 'bad: expected a field name after "."', 'num 5']);
  });

  it('starts a number, or nothing, after anything else', () => {
    expect(short('a .5')).toEqual(['name a', 'num 0.5']);
    expect(short('(.5')).toEqual(['op (', 'num 0.5']);
    expect(short('.b')).toEqual(['bad: unexpected character "."', 'name b']);
    expect(short('"a".b')).toEqual(['str a', 'bad: unexpected character "."', 'name b']);
  });

  it('is part of a range before another one', () => {
    expect(short('a..b')).toEqual(['name a', 'op ..', 'name b']);
    expect(short('1..5')).toEqual(['num 1', 'op ..', 'num 5']);
  });
});

it('reads long runs of one character in one pass', () => {
  for (const part of ['1', '1_', '_', '"\\', '"a\n', '(', '/', '1e+']) expect(tokenize('b', part.repeat(50_000)).at(-1)).toMatchObject({ t: 'eof', span: { end: 50_000 * part.length } });
});
