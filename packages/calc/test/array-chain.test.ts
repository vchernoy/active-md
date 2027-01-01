import { describe, expect, it } from 'vitest';
import { byArray } from '../src/array-chain.js';
import type { Expr, Span } from '../src/types.js';

const span: Span = { block: 'b', start: 0, end: 0, line: 1, column: 1 };
const read = (array: Expr): Expr => ({ kind: 'arrayRef', name: 'a', cell: { expr: array }, span });
const list = (...items: Expr[]): Expr => ({ kind: 'array', items, span });

describe('a pass over arrays that read one another', () => {
  it('takes each array once, after the ones it reads', () => {
    const first = list(), left = list(read(first)), right = list(read(first), read(left)), last = list(read(left), read(right), read(left));
    const names = new Map<Expr, string>([[first, 'first'], [left, 'left'], [right, 'right'], [last, 'last']]);
    const order: string[] = [];
    const memo = new WeakMap<Expr, string>();
    const pass = (e: Expr): string => { order.push(names.get(e)!); return names.get(e)!; };
    expect(byArray(last, memo, pass)).toBe('last');
    expect(order).toEqual(['first', 'left', 'right', 'last']);
    expect(byArray(right, memo, pass)).toBe('right');
    expect(order).toHaveLength(4);
  });

  it('finds the arrays that a called function reads', () => {
    const inner = list();
    const target = { name: 'f', params: [], binders: [], paramSpans: [], body: read(inner), span, free: new Set<string>(), depth: 1 };
    const order: Expr[] = [];
    const outer = list({ kind: 'call', fn: 'f', args: [], span, target });
    byArray(outer, new WeakMap(), e => { order.push(e); return true; });
    expect(order).toEqual([inner, outer]);
  });

  it('does not nest, however long the chain is', () => {
    let last = list();
    for (let i = 0; i < 100_000; i++) last = list(read(last));
    const lengths = new WeakMap<Expr, number>();
    const length = (e: Expr): number => (e.kind === 'array' && e.items[0]?.kind === 'arrayRef' ? 1 + lengths.get(e.items[0].cell.expr!)! : 0);
    expect(byArray(last, lengths, length)).toBe(100_000);
  });
});
