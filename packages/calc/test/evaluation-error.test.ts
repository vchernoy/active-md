import { describe, expect, it } from 'vitest';
import { Budget } from '../src/budget.js';
import { calcError, dependsOnError, EvalError, failure, readName } from '../src/evaluation-error.js';
import { inFrame, inFunction, type Frame } from '../src/frames.js';
import type { Expr, ExprOf, Span, UserFunction } from '../src/types.js';
import { span } from './evaluating.js';
import { num, ref } from './resolving.js';

describe('the error that an exception stands for', () => {
  it('is its own, or the nesting limit where the JS stack ran out', () => {
    const budget = new Budget(10, 5), own = failure('no', span);
    expect(calcError(own, budget, 0)).toBe(own);
    budget.enter(); budget.enter();
    expect(calcError(new RangeError('Maximum call stack size exceeded'), budget, 1).result).toEqual({ kind: 'error', message: 'the calculation is nested too deeply (limit 5)' });
    expect(budget.nesting()).toBe(1);
  });

  it('is none for a bug, which is thrown on', () => {
    const bug = new TypeError('x is undefined');
    expect(() => calcError(bug, new Budget(10), 0)).toThrow(bug);
  });
});

it('names what was read as its author wrote it', () => {
  expect([readName(ref('@0:base') as ExprOf<'ref'>), readName({ ...ref('@0:base'), shown: 'rates.base' } as ExprOf<'ref'>)]).toEqual(['base', 'rates.base']);
  expect(dependsOnError('rates.base', span).result).toEqual({ kind: 'error', message: 'depends on an error in rates.base', span });
});

describe('the function that an error is in', () => {
  const at = (start: number, block = 'b'): Span => ({ ...span, block, start, end: start + 2 });
  const fn: UserFunction = { name: 'f', params: ['x'], binders: ['x'], paramSpans: [], body: num(1), span: { ...span, start: 10, end: 30 }, free: new Set(), depth: 1 };
  const call = (site?: number | string): ExprOf<'call'> => ({ kind: 'call', fn: 'f', args: [], target: fn, span, ...(site === undefined ? {} : { site }) });
  const message = (e: unknown): string => (e as EvalError).result.message;

  it('is named with the line or the module of the call, when the host gave one', () => {
    const e = failure('division by zero', at(12));
    expect([call(), call(7), call('loan')].map(c => message(inFunction(e, fn, c)))).toEqual([
      'division by zero (in f)', 'division by zero (in f, called on line 7)', 'division by zero (in f, called in module loan)',
    ]);
  });

  it('is named once, by the innermost function', () => {
    const inner = inFunction(failure('no', at(12)), fn, call(7));
    expect(inFunction(inner, fn, call(9))).toBe(inner);
  });

  it('is not named for an argument, another block, an error without a place or a bug', () => {
    const bug = new TypeError('x');
    for (const e of [failure('no', at(5)), failure('no', at(12, 'other')), new EvalError({ kind: 'error', message: 'no' }), bug]) expect(inFunction(e, fn, call(7))).toBe(e);
  });

  it('is that of the frame where lazy code was written', () => {
    const defs = new Map<string, Expr>(), values = new Map();
    const body: Frame = { defs, values, call: { caller: undefined, fn, expr: call(7) } }, e = failure('no', at(12));
    expect(message(inFrame(e, { defs, values, parent: { defs, values, parent: body } }))).toBe('no (in f, called on line 7)');
    expect([inFrame(e, { defs, values }), inFrame(e, undefined)]).toEqual([e, e]);
  });
});
