import { describe, expect, it } from 'vitest';
import { createSession, evaluate, parse, parseExpression } from '../src/index.js';

const program = (text: string) => parse([{ id: 'semi', text }]);

describe('top-level statement separators', () => {
  it('evaluates input declarations and definitions in source order and tracks live dependencies', () => {
    const p = program('input n = 5 in 0..10; x = n * 2; y = x + 1');
    expect(p.diagnostics).toEqual([]);
    expect(p.definitions.map(d => d.name)).toEqual(['n', 'x', 'y']);
    const s = createSession(p);
    expect(s.get('y')).toMatchObject({ kind: 'value', value: 11 });
    expect(s.set('n', 7)).toBeUndefined();
    expect(s.get('x')).toMatchObject({ kind: 'value', value: 14 });
    expect(s.get('y')).toMatchObject({ kind: 'value', value: 15 });
  });

  it('mixes separators and ignores leading, repeated and trailing empty segments', () => {
    const p = program(';\n;; input a = 2; input b = 3\nx = (a +\n b);;\ny = x * 2;\n;');
    expect(p.diagnostics).toEqual([]);
    expect(p.definitions.map(d => d.name)).toEqual(['a', 'b', 'x', 'y']);
    expect(evaluate(p).get('y')).toMatchObject({ kind: 'value', value: 10 });
    expect(program(';;\n; // empty; still empty\n;').definitions).toEqual([]);
  });

  it('keeps semicolons in comments through the physical line end, including parenthesized comments', () => {
    const p = program('a = 1; // ignored = 9; bad ?\nb = (a + // ; also ignored\n 2); c = b + 1');
    expect(p.diagnostics).toEqual([]);
    expect(p.definitions.map(d => d.name)).toEqual(['a', 'b', 'c']);
    expect(evaluate(p).get('c')).toMatchObject({ kind: 'value', value: 4 });
  });

  it('preserves spans for statements and semantic errors after a separator', () => {
    const p = program('a = 1; a = 2; b = later; later = 3');
    expect(p.diagnostics).toEqual([
      expect.objectContaining({ message: expect.stringContaining('already defined'), span: { block: 'semi', start: 7, end: 8, line: 1, column: 8 } }),
      expect.objectContaining({ message: expect.stringContaining('before it is defined'), span: { block: 'semi', start: 18, end: 23, line: 1, column: 19 } }),
    ]);
    expect(p.definitions.find(d => d.name === 'later')?.span).toMatchObject({ start: 25, line: 1, column: 26 });
  });

  it('reports an incomplete statement at its separator and recovers to the next statement', () => {
    const p = program('a = ; b = 2;\n c = ?; d = 4');
    expect(p.diagnostics.map(d => d.span)).toEqual([
      { block: 'semi', start: 4, end: 5, line: 1, column: 5 },
      { block: 'semi', start: 18, end: 19, line: 2, column: 6 },
    ]);
    expect(evaluate(p).get('d')).toMatchObject({ kind: 'value', value: 4 });
  });

  it.each(['x = min(1; 2)', 'x = (1; 2)'])('rejects semicolons inside expressions: %s', text => {
    const p = program(text);
    expect(p.diagnostics).toHaveLength(1);
    expect(p.diagnostics[0]?.span).toMatchObject({ start: text.indexOf(';'), end: text.indexOf(';') + 1, line: 1, column: text.indexOf(';') + 1 });
  });

  it.each(['1; 2', '1;', ';1', 'min(1; 2)'])('does not accept separators in a standalone binding expression: %s', text => {
    const result = parseExpression(program(''), text);
    expect(result.expr).toBeUndefined();
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]?.span.start).toBe(text.indexOf(';'));
  });
});
