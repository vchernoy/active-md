import { describe, expect, it } from 'vitest';
import { tokenize } from '../src/lexer.js';
import { ParseError } from '../src/parse-error.js';
import { isOp, TokenCursor } from '../src/token-cursor.js';

const at = (text: string): TokenCursor => new TokenCursor(tokenize('c', text));
const thrown = (f: () => unknown): ParseError => {
  try { f(); } catch (e) { if (e instanceof ParseError) return e; throw e; }
  throw new Error('nothing was thrown');
};
/** The source that a span covers. */
const source = (text: string, { start, end }: { start: number; end: number }): string => text.slice(start, end);

describe('the place in the tokens of a block', () => {
  it('reads, looks ahead and goes back', () => {
    const p = at('a = 1');
    expect([p.next(), p.peek(), p.prev(), p.at(2)].map(t => 'value' in t ? t.value : t.t)).toEqual(['a', '=', 'a', 1]);
    expect(p.pos).toBe(1);
    p.pos = 0;
    expect(p.peek()).toMatchObject({ value: 'a' });
    expect(p.slice(1, 3)).toHaveLength(2);
  });

  it('expects an operator and says which one', () => {
    const p = at('( 1');
    expect(p.expectOp('(')).toMatchObject({ value: '(' });
    expect(thrown(() => p.expectOp(')'))).toMatchObject({ message: 'expected ")"', span: { start: 2, end: 3 } });
  });

  it('knows where a line and a statement end', () => {
    const ends = (text: string) => { const p = at(text); return [p.atEnd(), p.atStatementEnd()]; };
    expect(ends('\n')).toEqual([true, true]);
    expect(ends('')).toEqual([true, true]);
    expect(ends(';')).toEqual([false, true]);
    expect(ends('a')).toEqual([false, false]);
  });

  it('reads newlines as spaces, and remembers only those before a token that could start a statement', () => {
    const p = at('a\n\nb\nthen');
    p.next();
    p.continueLine();
    expect(p.glued).toEqual([{ before: expect.objectContaining({ start: 0 }), next: 3 }]);
    p.next();
    p.continueLine();
    expect(p.peek()).toMatchObject({ value: 'then' });
    expect(p.glued).toHaveLength(1);
    p.continueLine(); // not at a newline
    expect(p.peek()).toMatchObject({ value: 'then' });
  });

  it('continues only to the token that is asked for', () => {
    const p = at('a\n(\nb');
    p.next();
    p.continueIf(t => isOp(t, '['));
    expect(p.pos).toBe(1);
    p.continueIf(t => isOp(t, '('));
    expect(p.peek()).toMatchObject({ value: '(' });
  });
});

describe('patterns', () => {
  it('tells a pattern from a block by the "=" after it, also on the next line', () => {
    expect(['{ a, b } = r', '{ a }\n= r', '{ a }', '{ a = 1; a }', '{ a', '[a] = r'].map(text => at(text).atPattern())).toEqual([true, true, false, false, false, false]);
    expect(['[a, b] = r', '[a]\n= r', '[a]', '[a', '{ a } = r'].map(text => at(text).atArrayPattern())).toEqual([true, true, false, false, false]);
  });

  it('reads a record pattern and leaves the rest', () => {
    const p = at('{ a, b: c } = r');
    expect(p.recordPattern().fields.map(f => f.field)).toEqual(['a', 'b']);
    expect(p.peek()).toMatchObject({ value: '=' });
    expect(thrown(() => at('{ if } = r').recordPattern()).message).toBe('"if" is a reserved word');
  });

  // Where the statement resumes decides whether the next line is a statement of its own or a part of this one.
  it.each([
    ['[x, y] = a', 'a'],
    ['[x, y] =\n  a', 'a'],
    ['[x, y] =\nz = 1', '\n'],
    ['[x, y] =\n{ z } = r', '\n'],
    ['[x, y] =\ninput z = 1', '\n'],
    ['[x, y]', undefined],
  ])('an array pattern is rejected, and parsing resumes after its right side: %j', (text, resume) => {
    const e = thrown(() => at(text).rejectArrayPattern());
    expect(e.message).toContain('array patterns are not supported');
    expect(source(text, e.span)).toBe('[x, y]');
    expect(e.resumeAt && source(text, e.resumeAt.span)).toBe(resume);
  });

  it('rejects nothing else', () => {
    for (const text of ['x', '{ x } = r', '[x']) expect(() => at(text).rejectArrayPattern()).not.toThrow();
  });
});
