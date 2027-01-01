import { describe, expect, it } from 'vitest';
import { MAX_ARRAY_LENGTH } from '../src/builtins.js';
import type { Expr } from '../src/index.js';
import { cost } from '../src/static-cost.js';
import { written } from './expression-helpers.js';

const head = 'input k = 1 in 0..9\nxs = [k, 2, 3]\nfn f(a) a + 1\nfn eq(a, b) a == b\n';
const of = (text: string): number => cost(written(`${head}y = ${text}`).of('y'));

describe('the most steps an expression can take', () => {
  it('a step per node', () => {
    expect([of('k'), of('k + 1'), of('-k'), of('if k then 1 else k')]).toEqual([1, 3, 2, 4]);
  });

  it('a call adds the body of its function, once', () => {
    expect(of('f(k)')).toBe(1 + 1 + cost(written(head).program.functions!.get('f')!.body));
  });

  it('an array adds a step per element, and a loop its body for each', () => {
    // The list: itself, two elements, and a step for each.
    expect(of('sum([k, 2])')).toBe(1 + 5 + 2);
    const element = 1 + of('k + 1');
    expect(of('sum(for x in [1, 2, 3, 4] do x + 1)')).toBe(1 + (1 + 9 + 4 * element) + 4);
    expect(of('fold s = 0 for x in [1, 2, 3, 4] do s + x')).toBe(1 + 1 + 9 + 4 * element);
    expect(of('k in [1, 2, 3]')).toBe(1 + 1 + 7 + 3);
    // A document array costs its own expression, and its length is known through the reference.
    expect(of('sum(xs)')).toBe(1 + (1 + 7) + 3);
    expect(of('sum(range(1, k))')).toBe(1 + 3 + MAX_ARRAY_LENGTH + MAX_ARRAY_LENGTH);
  });

  it('is unknown for a comparison whose type only the call fixes, except over no elements', () => {
    const body = written(head).program.functions!.get('eq')!.body;
    expect(cost(body)).toBe(Infinity);
    const span = body.span;
    const over = (items: Expr[]): Expr => ({ kind: 'for', name: 'x', nameSpan: span, source: { kind: 'array', items, span }, body, span });
    expect(cost(over([{ kind: 'num', value: 1, span }]))).toBe(Infinity);
    expect(cost(over([]))).toBe(2);
  });

  it('uses the steps written on a node that stands for more', () => {
    const span = { block: 'b', start: 0, end: 0, line: 1, column: 1 };
    expect(cost({ kind: 'num', value: 1, span, steps: 40 })).toBe(40);
  });
});
