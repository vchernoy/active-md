import { describe, expect, it } from 'vitest';
import { parseConstraint, startsConstraint } from '../src/constraint-syntax.js';
import { ExprParser } from '../src/expression-parser.js';
import { tokenize } from '../src/lexer.js';
import { ParseError } from '../src/parse-error.js';
import { MAX_ARRAY_INPUT_LENGTH, MAX_STRING_BYTES } from '../src/types.js';

const parser = (text: string, maxDepth = 200): ExprParser => new ExprParser(tokenize('c', text), { maxDepth });
type Options = { shapeOnly?: boolean; maxDepth?: number };
/** The constraint that `text` starts with, where the names `xs` and `words` are defined above. */
const read = (text: string, { shapeOnly, maxDepth }: Options = {}) => parseConstraint(parser(text, maxDepth), new Set(['xs', 'words']), shapeOnly);
/** The error, and where it is. */
function error(text: string, options?: Options): string {
  try { read(text, options); } catch (e) { if (e instanceof ParseError) return `${e.message} @${e.span.start}`; throw e; }
  throw new Error(`${text} has no error`);
}
const ANY_LENGTH = { min: 0, max: MAX_ARRAY_INPUT_LENGTH };

describe('a leaf', () => {
  it('is a type, a string with a length, or a range', () => {
    expect(read('number')).toEqual({ kind: 'number' });
    expect(read('string')).toEqual({ kind: 'string', size: { min: 0, max: MAX_STRING_BYTES } });
    expect(read('string[1..20]')).toEqual({ kind: 'string', size: { min: 1, max: 20 } });
    expect([read('0..10'), read('-1.5..'), read('..+3')]).toEqual([
      { kind: 'number', range: { min: 0, max: 10 } }, { kind: 'number', range: { min: -1.5, max: Infinity } }, { kind: 'number', range: { min: -Infinity, max: 3 } },
    ]);
    // -0 is 0.
    expect(Object.is((read('-0..1') as { range: { min: number } }).range.min, 0)).toBe(true);
  });

  it('is a list of values, when it starts as an expression', () => {
    for (const text of ['["S", "M"]', 'xs', '(xs)', 'range(1, 3)', 'if 1 then xs else xs', 'other(2)']) expect(read(text), text).toMatchObject({ kind: 'list' });
    expect(error('xs..3')).toBe('a range inside a record or array constraint has literal bounds, such as 0..10 @0');
  });

  it('is not another name', () => {
    expect(error('{ a: wrods }')).toBe('expected number, string, a range, a list of values, a record or an array constraint; "wrods" is not a list defined above @5');
    expect(error('"S"')).toBe('expected number, string, a range, a list of values, a record or an array constraint @0');
  });
});

describe('an array and a record', () => {
  it('hold any constraint, on one line or more', () => {
    expect(read('array of number')).toEqual({ kind: 'array', size: ANY_LENGTH, element: { kind: 'number' } });
    expect(read('array[2]\nof\narray [..3] of {\n  x\n: number,\n\n  y: 0..1,\n}')).toEqual({
      kind: 'array', size: { min: 2, max: 2 }, element: {
        kind: 'array', size: { min: 0, max: 3 }, element: {
          kind: 'record', fields: new Map([['x', { kind: 'number' }], ['y', { kind: 'number', range: { min: 0, max: 1 } }]]) } } });
  });

  it('need their parts', () => {
    expect(error('array number')).toBe('expected "of" in input constraint @6');
    expect(error('array[2 of number')).toBe('expected ".." in input constraint @8');
    expect(error('{}')).toBe('expected a field name in the record constraint @1');
    expect(error('{ x number }')).toBe('expected ":" in input constraint @4');
    expect(error('{ x: number y: number }')).toBe('expected "," in input constraint @12');
    expect(error('{ x: number, x: number }')).toBe('duplicate field "x" in record constraint @13');
    expect(error('{ if: number }')).toBe('"if" is a reserved word @2');
  });

  it('have a limit on fields, on leaves in all and on depth', () => {
    const fields = (n: number, of = 'number') => `{ ${Array.from({ length: n }, (_, i) => `f${i}: ${of}`).join(', ')} }`;
    expect(read(fields(64))).toMatchObject({ kind: 'record' });
    expect(error(fields(65))).toMatch(/^a record can have at most 64 fields @/);
    expect(read(fields(50, fields(40)))).toMatchObject({ kind: 'record' });
    expect(error(fields(51, fields(40)))).toMatch(/^input constraint exceeds 2000 numeric fields @/);
    expect(read('array of number', { maxDepth: 2 })).toMatchObject({ kind: 'array' });
    expect(error('array of array of number', { maxDepth: 2 })).toBe('input constraint is nested too deeply @18');
  });
});

describe('bounds', () => {
  it('of a length are whole numbers up to its limit', () => {
    expect(error('array[257] of number')).toBe('array length must be a whole number from 0 to 256 @6');
    expect(error('array[1..2.5] of number')).toBe('array length must be a whole number from 0 to 256 @9');
    expect(error('string[-1]')).toBe('string length must be a whole number from 0 to 4096 @7');
    expect(read('string[4096]')).toMatchObject({ size: { min: 4096, max: 4096 } });
  });

  it('are in order, and numbers', () => {
    expect(error('array[3..1] of number')).toBe('the length range 3..1 is empty @6');
    expect(error('{ a: 2..1 }')).toBe('the range 2..1 is empty @5');
    expect(error('{ a: - }')).toBe('expected a numeric bound @7');
    expect(error('array[xs] of number')).toBe('expected a numeric bound @6');
    expect(error('{ a: 5 }')).toBe('expected ".." in input constraint @7');
  });

  it('leave the line after an open range to the next statement', () => {
    const p = parser('0..\nz = 1');
    parseConstraint(p, new Set());
    expect(p.peek().t).toBe('nl');
    expect(read('0..\n10')).toMatchObject({ range: { min: 0, max: 10 } });
  });
});

it('an input of a module has only a type', () => {
  const only = 'module inputs support shapes only, without sizes, ranges or lists of values';
  expect(read('{ a: number, b: array of string }', { shapeOnly: true })).toMatchObject({ kind: 'record' });
  expect(error('array[2] of number', { shapeOnly: true })).toBe(`${only} @6`);
  expect(error('string[2]', { shapeOnly: true })).toBe(`${only} @7`);
  expect(error('0..3', { shapeOnly: true })).toBe(`${only} @0`);
  expect(error('{ a: [1, 2] }', { shapeOnly: true })).toBe(`${only} @5`);
  expect(error('{ a: other }', { shapeOnly: true })).toBe('expected number, string, a record or an array constraint @5');
});

describe('whether a constraint starts here', () => {
  const starts = (text: string, recordDefault?: boolean): boolean => { const p = parser(text), found = startsConstraint(p, recordDefault); expect(p.pos).toBe(0); return found; };
  it('is told by `array … of`, and by a brace when the default is a record', () => {
    expect([starts('array of number'), starts('array[1..2] of number'), starts('\narray\n[..+3]\nof\nnumber')]).toEqual([true, true, true]);
    expect([starts('{ x: number }', true), starts('{ x: 2 }.x..5', false)]).toEqual([true, false]);
  });
  it('leaves names that an author can define', () => {
    expect([starts('array[0]..10'), starts('array'), starts('array\nof = 10'), starts('number..10'), starts('xs')]).toEqual([false, false, false, false, false]);
    // An index expression is not scanned to its end.
    expect([starts('array[1 + 2 + 3 + 4] of number'), starts('array[1')]).toEqual([false, false]);
  });
});
