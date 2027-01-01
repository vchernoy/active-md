import { describe, expect, it } from 'vitest';
import { Budget } from '../src/evaluate.js';
import { foldClosed } from '../src/simplify-fold.js';
import type { Expr, ExprOf, Span } from '../src/types.js';

const span: Span = { block: 'b', start: 0, end: 3, line: 1, column: 1 };
const num = (value: number): Expr => ({ kind: 'num', value, span });
const bin = (op: ExprOf<'bin'>['op'], left: Expr, right: Expr, more: object = {}): Expr => ({ kind: 'bin', op, left, right, span, ...more });
const ref: Expr = { kind: 'ref', name: 'k', span };
/** A comparison of two records of `fields` fields, whose cost only the call would tell. */
const records = (fields: number): Expr => {
  const record: Expr = { kind: 'record', fields: Array.from({ length: fields }, (_, i) => ({ name: `f${i}`, nameSpan: span, expr: num(i) })), span };
  return bin('==', record, record, { compareSteps: Infinity });
};

describe('folding a closed expression', () => {
  it('gives its value, with the steps it stands for', () => {
    expect(foldClosed(bin('+', num(2), num(3)), new Budget(100))).toEqual({ kind: 'num', value: 5, span, steps: 3 });
    expect(foldClosed({ kind: 'call', fn: 'join', args: [{ kind: 'str', value: 'a', span }, { kind: 'str', value: 'b', span }], span }, new Budget(10_000))).toMatchObject({ kind: 'str', value: 'ab' });
    expect(foldClosed(bin('*', num(2), { kind: 'none', span }), new Budget(100))).toEqual({ kind: 'none', span, steps: 3 });
  });

  it('leaves an expression that reads a name, fails or runs out of steps as it is', () => {
    const budget = new Budget(100);
    for (const e of [bin('+', ref, num(1)), bin('/', num(1), num(0))]) expect(foldClosed(e, budget)).toBe(e);
    const long = bin('+', num(1), num(2));
    expect(foldClosed(long, new Budget(2))).toBe(long);
  });

  it('leaves one unfolded that nests past the limit, as an error of the expression', () => {
    let e = num(1);
    for (let i = 0; i < 100; i++) e = { kind: 'neg', arg: e, span };
    expect(foldClosed(e, new Budget(1000, 50))).toBe(e);
    expect(foldClosed(e, new Budget(1000, 200))).toMatchObject({ kind: 'num', value: 1, steps: 101 });
  });
});

describe('folding a comparison of unknown cost', () => {
  it('charges the steps it took, when it succeeds', () => {
    const budget = new Budget(1000), e = records(5);
    const folded = foldClosed(e, budget) as ExprOf<'num'>;
    expect(folded).toMatchObject({ kind: 'num', value: 1 });
    expect(folded.steps).toBeGreaterThan(5);
    expect(budget.remaining()).toBe(1000 - folded.steps!);
  });

  it('charges nothing for one that is too big, but all the trials share one allowance', () => {
    const budget = new Budget(200), small = records(5), big = records(500);
    expect(foldClosed(big, budget)).toBe(big);
    expect(budget.remaining()).toBe(200);
    // The first trial used the allowance up, so even one that fits is left alone.
    expect(foldClosed(small, budget)).toBe(small);
    expect(foldClosed(small, new Budget(200))).toMatchObject({ kind: 'num', value: 1 });
  });

  it('spends only the allowance while input metadata is read', () => {
    const budget = Budget.metadata(1000, 1000);
    expect(foldClosed(records(5), budget)).toMatchObject({ kind: 'num', value: 1 });
    expect(budget.remaining()).toBe(1000);
  });
});
