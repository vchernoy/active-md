import { describe, expect, it } from 'vitest';
import { createSession, parse } from '../src/index.js';

/** The part of the length analysis (CALC-NESTED "Lengths") that rows= needs: CompiledRows.rowsLength(). */

const lengthOf = (source: string, rows: string) => {
  const program = parse([{ id: 'calc', text: source }]);
  expect(program.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  return createSession(program).compileRows({ rows, cells: ['1'] }).rowsLength();
};
const DOC = `input n = 5 in 1..200
input m = 2 in 0..3
input flag = 0 in 0..1
input picks = [1] in 1..9
off = 2 > 3
k = n * 2 + 1
fn f(x) [x, x]
years = range(1, n)
grown = scan s = 0 for y in years do s + y
three = [1, 2, 3]
`;

describe('rowsLength', () => {
  it('knows literals, constant ranges and arrays named for them', () => {
    expect(lengthOf(DOC, '[1, 2, 3]')).toEqual({ min: 3, max: 3 });
    expect(lengthOf(DOC, 'three')).toEqual({ min: 3, max: 3 });
    expect(lengthOf(DOC, '[]')).toEqual({ min: 0, max: 0 });
    expect(lengthOf(DOC, 'range(5, 4)')).toEqual({ min: 0, max: 0 });
    expect(lengthOf(DOC, 'range(-2, 2)')).toEqual({ min: 5, max: 5 });
  });

  it('bounds ranges by the inputs they read, exactly for related ends', () => {
    expect(lengthOf(DOC, 'years')).toEqual({ min: 1, max: 200 });
    expect(lengthOf(DOC, 'range(n, n + 4)')).toEqual({ min: 5, max: 5 });
    expect(lengthOf(DOC, 'range(1, k)')).toEqual({ min: 3, max: 401 });
    expect(lengthOf(DOC, 'range(m, 2)')).toEqual({ min: 0, max: 3 });
    expect(lengthOf(DOC, 'range(1, min(n, 10))')).toEqual({ min: 1, max: 10 });
    expect(lengthOf(DOC, 'range(1, -m)')).toEqual({ min: 0, max: 0 });
    // Past the most an array can hold, range is an error; the length stops at that limit.
    expect(lengthOf(DOC, 'range(1, n * 1000)')).toEqual({ min: 1000, max: 10_000 });
  });

  it('follows for, scan, filters and left-out elements', () => {
    expect(lengthOf(DOC, 'for y in years do y * 2')).toEqual({ min: 1, max: 200 });
    expect(lengthOf(DOC, 'grown')).toEqual({ min: 1, max: 200 });
    expect(lengthOf(DOC, 'for y in years if y > 3 do y')).toEqual({ min: 0, max: 200 });
    expect(lengthOf(DOC, 'for y in three do if y > 1 then y')).toEqual({ min: 0, max: 3 });
  });

  it('picks the branch of a constant condition and joins the branches of a live one', () => {
    expect(lengthOf(DOC, 'if off then three else []')).toEqual({ min: 0, max: 0 });
    expect(lengthOf(DOC, 'if not off then three else []')).toEqual({ min: 3, max: 3 });
    expect(lengthOf(DOC, 'if flag then three else [1]')).toEqual({ min: 1, max: 3 });
    expect(lengthOf(DOC, '{ xs = [1, 2]; three }')).toEqual({ min: 3, max: 3 });
  });

  it('gives array inputs no bound: their members are the options of a checkbox group, which calc does not see', () => {
    expect(lengthOf(DOC, 'picks')).toBeUndefined();
    expect(lengthOf(DOC, 'for x in picks do x')).toBeUndefined();
  });

  it('gives no bound where it cannot follow the value', () => {
    expect(lengthOf(DOC, 'f(1)')).toBeUndefined();
    expect(lengthOf(DOC, '{ a = n; range(1, a) }')).toBeUndefined();
    expect(lengthOf('input q = 3\nxs = range(1, q)', 'xs')).toBeUndefined();
    expect(lengthOf(DOC, 'range(1, n / 2)')).toBeUndefined();
  });

  it('is undefined without rows, and for rows with a problem', () => {
    const session = createSession(parse([{ id: 'calc', text: DOC }]));
    expect(session.compileRows({ from: '0', next: 'row + 1', cells: ['row'] }).rowsLength()).toBeUndefined();
    expect(session.compileRows({ rows: 'n', cells: ['row'] }).rowsLength()).toBeUndefined();
  });
});
