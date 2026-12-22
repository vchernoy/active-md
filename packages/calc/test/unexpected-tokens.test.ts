import { describe, expect, it } from 'vitest';
import { parse } from '../src/index.js';

const diagnostics = (text: string) => parse([{ id: 'b0', text }]).diagnostics;
const message = (text: string) => diagnostics(text)[0]?.message;

// #635: a token that can't continue a statement is named; it is never printed as an empty "".
describe('unexpected tokens', () => {
  it('names a character the lexer rejected, with a hint for typographic operators', () => {
    expect(message('z = 2 ≤ 3')).toBe('unexpected character "≤"; use "<="');
    expect(message('z = 2 ≥ 3')).toBe('unexpected character "≥"; use ">="');
    expect(message('z = 2 ≠ 3')).toBe('unexpected character "≠"; use "!="');
    expect(message('z = 5 − 3')).toBe('unexpected character "−"; use "-" (a plain hyphen-minus)');
    expect(message('z = 2 @ 3')).toBe('unexpected character "@"');
  });

  it('points at the rejected character', () => {
    const d = diagnostics('z = 2 ≤ 3')[0]!;
    expect(d.span).toMatchObject({ line: 1, column: 7 });
    expect(d.span.end - d.span.start).toBe(1);
  });

  it('reports a whole astral character, not half of it', () => {
    const d = diagnostics('z = 2 😀 3')[0]!;
    expect(d.message).toBe('unexpected character "😀"');
    expect(d.span.end - d.span.start).toBe(2);
  });

  it('suggests straight quotes for typographic ones', () => {
    expect(message('s = “hi”')).toBe('unexpected character "“"; use straight double quotes "…"');
  });

  it('names a string after an expression', () => {
    expect(message('x = 1 "a"')).toBe('unexpected a string after the expression');
  });

  it('keeps the other trailing-token messages', () => {
    expect(message('x = 1 2')).toBe('unexpected "2" after the expression');
    expect(message('x = 1 y')).toBe('unexpected "y" after the expression');
    expect(message('fn f(a) a 2')).toMatch(/^unexpected "2" after the body of f/);
    expect(message('assert 1 == 1 2')).toBe('unexpected "2" after the assertion');
    expect(message('x = { a = 1 ≤ }')).toMatch(/^unexpected character "≤"/);
  });
});
