/** The chain of a row generator, from its prepared expressions. rows.test.ts tests generators as a document writes them. */
import { describe, expect, it } from 'vitest';
import { Budget } from '../src/budget.js';
import { evaluateRows, type RowsProgram } from '../src/evaluate-rows.js';
import type { Expr } from '../src/types.js';
import { span } from './evaluating.js';
import { at, none, num, ref, str } from './resolving.js';

const row = ref('row');
const bin = (op: '+' | '-' | '/' | '>=', left: Expr, right: Expr): Expr => ({ kind: 'bin', op, left, right, span });
const list = (...items: Expr[]): Expr => ({ kind: 'array', items, span });
const record = (fields: Record<string, Expr>): Expr => ({ kind: 'record', fields: Object.entries(fields).map(([name, expr]) => ({ name, nameSpan: span, expr })), span });
const field = (name: string): Expr => ({ kind: 'field', of: row, name, nameSpan: span, span });
const plus = bin('+', row, num(1));

type Parts = Partial<Pick<RowsProgram, 'from' | 'until' | 'cells' | 'missing' | 'displayColumns'>> & { next?: Expr; rows?: Expr };
const run = (parts: Parts, max = 5, every = 1, budget = new Budget(1000)) => {
  const { count, shown, cells, end } = evaluateRows({ name: 'row', cells: [row], ...parts } as unknown as RowsProgram, () => undefined, max, every, budget);
  return { count, shown, end, cells: cells.map(r => r.map(c => (c.kind === 'error' ? c.message : c.kind === 'none' ? null : c.value))) };
};

describe('rows that each come from the one before', () => {
  it('end with the row for which until holds, or with the limit', () => {
    expect(run({ from: num(1), next: plus, until: bin('>=', row, num(3)) })).toEqual({ count: 3, shown: [0, 1, 2], cells: [[1], [2], [3]], end: { kind: 'until' } });
    expect(run({ from: num(1), next: plus }, 3, 5)).toEqual({ count: 3, shown: [0, 2], cells: [[1], [3]], end: { kind: 'max' } });
    for (const max of [0, -1, NaN]) expect(run({ from: num(1), next: plus }, max)).toEqual({ count: 0, shown: [], cells: [], end: { kind: 'max' } });
  });

  it('end with an error at the row it is about', () => {
    const fails = bin('/', num(1), bin('-', row, num(2)));
    expect(run({ from: bin('/', num(1), num(0)), next: plus })).toMatchObject({ count: 0, end: { kind: 'error', part: 'from', row: 0, message: 'division by zero', span } });
    expect(run({ from: num(1), next: plus, until: bin('>=', fails, num(5)) })).toMatchObject({ count: 2, end: { kind: 'error', part: 'until', row: 1 } });
    expect(run({ from: num(1), next: { kind: 'if', args: [bin('>=', row, num(2)), fails, plus], span } })).toMatchObject({ count: 2, end: { kind: 'error', part: 'next', row: 1 } });
  });

  it('are all records or all numbers', () => {
    expect(run({ from: num(1), next: record({ a: row }) })).toMatchObject({ count: 1, end: { part: 'next', row: 0, message: 'next must give a number, like from' } });
    expect(run({ from: record({ a: num(1) }), next: num(1), cells: [field('a')] })).toMatchObject({ count: 1, cells: [[1]], end: { part: 'next', row: 0, message: 'next must give a record, like from' } });
  });

  it('read a record of the row before in full, so that a long chain stays flat', () => {
    const r = run({ from: record({ a: num(1), b: num(0) }), next: record({ a: bin('+', field('a'), num(1)), b: bin('/', num(1), bin('-', field('a'), num(2))) }), cells: [field('a'), field('b')] }, 50, 1, new Budget(2000, 6));
    expect([r.count, r.end, r.cells[49]![0]]).toEqual([50, { kind: 'max' }, 50]);
    // The field that fails in one row is an error there alone.
    expect(r.cells.slice(1, 4).map(c => c[1])).toEqual([-1, 'division by zero', 1]);
  });
});

describe('rows of an array', () => {
  const rows = list(num(5), num(6));
  it('follow from, and end when they run out', () => {
    expect(run({ rows })).toEqual({ count: 2, shown: [0, 1], cells: [[5], [6]], end: { kind: 'done' } });
    expect(run({ from: num(4), rows })).toMatchObject({ count: 3, cells: [[4], [5], [6]], end: { kind: 'done' } });
    expect(run({ from: num(4), rows }, 3)).toMatchObject({ count: 3, end: { kind: 'max' } });
    expect(run({ rows: list() })).toMatchObject({ count: 0, end: { kind: 'done' } });
    expect(run({ rows, until: bin('>=', row, num(5)) })).toMatchObject({ count: 1, end: { kind: 'until' } });
  });

  it('that fail leave from as the only row, whose end is the one it has without them', () => {
    const bad = { rows: num(1) }, error = { kind: 'error', part: 'rows', message: 'rows must give an array', span: at(0) };
    expect(run(bad)).toMatchObject({ count: 0, end: { ...error, row: 0 } });
    expect(run({ ...bad, from: num(4) })).toMatchObject({ count: 1, cells: [[4]], end: { ...error, row: 1 } });
    expect(run({ ...bad, from: num(4) }, 0)).toMatchObject({ count: 0, end: { ...error, row: 1 } });
    expect(run({ ...bad, from: num(4) }, 1)).toMatchObject({ count: 1, end: { kind: 'max' } });
    expect(run({ ...bad, from: num(4), until: num(1) })).toMatchObject({ count: 1, end: { kind: 'until' } });
    expect(run({ ...bad, from: num(4), until: str('a') })).toMatchObject({ count: 1, end: { part: 'until', row: 0, message: 'this is a string, not a number' } });
  });

  it('are all records or all numbers', () => {
    expect(run({ rows: list(num(1), record({ a: num(1) })) })).toMatchObject({ count: 1, end: { part: 'rows', row: 1, message: 'every element of rows must be a number, like from' } });
    expect(run({ from: record({ a: num(1) }), rows, cells: [] })).toMatchObject({ count: 1, end: { part: 'rows', row: 1, message: 'every element of rows must be a record, like from' } });
  });
});

describe('cells', () => {
  it('give text and a missing number only in the columns for them, and keep the error of one that did not compile', () => {
    const cells = [str('a'), none(), { kind: 'error', message: 'no' }, str('b'), none()] as RowsProgram['cells'];
    expect(run({ rows: list(num(1)), cells, displayColumns: 1, missing: 2 }).cells).toEqual([['a', null, 'no', 'this is a string, not a number', 'this number is missing']]);
  });

  it('are charged to the same budget as the rows', () => {
    // One step for the first row and three for each that follows; then one for each cell.
    const r = run({ from: num(1), next: plus }, 5, 1, new Budget(1 + 4 * 3 + 3));
    const spent = 'the calculation took too many steps (limit 16)';
    expect([r.count, r.cells.map(c => c[0])]).toEqual([5, [1, 2, 3, spent, spent]]);
  });
});
