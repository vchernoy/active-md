import { describe, expect, it } from 'vitest';
import { children } from '../src/expr-children.js';
import { callsFunction, nesting } from '../src/expr-nesting.js';
import type { Expr } from '../src/index.js';
import { written } from './expression-helpers.js';

const head = 'input k = 1 in 0..9\nxs = [k + 1]\nys = for x in xs do x * 2\nfn f(a) a + 1\n';
const expr = (text: string): Expr => written(`${head}y = ${text}`).of('y');
const text = (e: Expr): string => (e.kind === 'ref' ? e.name : e.kind === 'num' ? `${e.value}` : e.kind);

describe('the expressions inside another', () => {
  it.each<[string, string[]]>([
    ['k', []], ['-k', ['k']], ['k - 1', ['k', '1']], ['k ?? 2', ['k', '2']], ['if k then 1 else 2', ['k', '1', '2']], ['max(k, 3)', ['k', '3']],
    ['{ a = 1; b = k; a * b }', ['1', 'k', 'bin']], ['xs[k]', ['arrayRef', 'k']], ['fold s = 7 for x in xs do k', ['7', 'arrayRef', 'k']],
  ])('%s', (source, inside) => { expect(children(expr(source)).map(text)).toEqual(inside); });

  it('a for has its condition before its body', () => {
    const e = written(`${head}ws = for x in xs if k do 5`).of('ws');
    expect(children(e).map(text)).toEqual(['arrayRef', 'k', '5']);
  });
});

describe('how deeply evaluation nests', () => {
  const depth = (source: string, local = new Map<string, number>()) => nesting(expr(source), local);

  it('counts the longest way down', () => {
    expect([depth('k'), depth('k + 1'), depth('k + (k + (k + 1))'), depth('max(1, -(-k), 2)')]).toEqual([1, 2, 4, 4]);
  });

  it('adds a local where it is read, a function to its deepest argument, and an array through its reference', () => {
    expect(depth('{ a = -k; b = -a; b + 1 }')).toBe(1 + 1 + 1 + (1 + 1 + 2));
    expect(depth('k + 1', new Map([['k', 10]]))).toBe(12);
    const f = written(head).program.functions!.get('f')!;
    expect(depth('f(k)') - depth('f(-k)')).toBe(-1);
    expect(depth('f(k)')).toBe(1 + f.depth + 1);
    // The index, the reference to ys, its for, the reference to xs, its list, and k + 1.
    expect(depth('ys[0]')).toBe(1 + 1 + 1 + 1 + 1 + 2);
  });
});

describe('whether an expression calls a function of the document', () => {
  it.each([['f(k)', true], ['{ t = f(1); k }', true], ['sum(for x in xs do f(x))', true], ['abs(k)', false], ['len(ys)', false]])('%s', (source, calls) => { expect(callsFunction(expr(source))).toBe(calls); });
});
