import { describe, expect, it } from 'vitest';
import { sourceOffset, sourcePositions } from '../src/source-navigation';

describe('sourceOffset', () => {
  it('maps logical lines including blanks, tabs and CRLF', () => {
    const text = 'first\r\n\r\n\tsecond\rlast\n';
    expect(sourceOffset(text, 1)).toBe(0);
    expect(sourceOffset(text, 2, 50)).toBe(7);
    expect(sourceOffset(text, 3, 2)).toBe(10);
    expect(sourceOffset(text, 4)).toBe(17);
    expect(sourceOffset(text, 5)).toBe(text.length);
  });
  it('clamps columns without crossing the line boundary and respects UTF-16', () => {
    expect(sourceOffset('😀a\nnext', 1, 2)).toBe(0);
    expect(sourceOffset('😀a\nnext', 1, 3)).toBe(2);
    expect(sourceOffset('😀a\nnext', 1, 999)).toBe(3);
    expect(sourceOffset('😀a\nnext', 2, 2)).toBe(5);
  });
  it('rejects invalid lines and columns', () => {
    for (const line of [undefined, 0, -1, 1.5, Infinity, NaN, 2])
      expect(sourceOffset('text', line, 1)).toBeUndefined();
    for (const column of [0, -1, 1.5, NaN, Infinity])
      expect(sourceOffset('text', 1, column)).toBeUndefined();
  });
});


describe('sourcePositions', () => {
  it('counts blank lines, a trailing newline, tabs and UTF-16 columns', () => {
    const position = sourcePositions('😀a\r\n\r\n\tsecond\rlast\n');
    expect(position(0)).toEqual({ line: 1, column: 1, lines: 5 });
    expect(position(1)).toEqual({ line: 1, column: 1, lines: 5 });
    expect(position(2)).toEqual({ line: 1, column: 3, lines: 5 });
    expect(position(3)).toEqual({ line: 1, column: 4, lines: 5 });
    expect(position(4)).toEqual({ line: 1, column: 4, lines: 5 });
    expect(position(5)).toEqual({ line: 2, column: 1, lines: 5 });
    expect(position(7)).toEqual({ line: 3, column: 1, lines: 5 });
    expect(position(8)).toEqual({ line: 3, column: 2, lines: 5 });
    expect(position(15)).toEqual({ line: 4, column: 1, lines: 5 });
    expect(position(20)).toEqual({ line: 5, column: 1, lines: 5 });
  });
  it('clamps offsets and does not turn a long wrapped line into more logical lines', () => {
    const position = sourcePositions('a'.repeat(100_000));
    expect(position(-1)).toEqual({ line: 1, column: 1, lines: 1 });
    expect(position(50_000)).toEqual({ line: 1, column: 50_001, lines: 1 });
    expect(position(200_000)).toEqual({ line: 1, column: 100_001, lines: 1 });
    expect(sourcePositions('')(0)).toEqual({ line: 1, column: 1, lines: 1 });
  });
});
