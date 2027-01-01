import { expect, it } from 'vitest';
import { countNodes, MAX_LEAVES, MAX_RESOLVED_NODES, tooDeep, tooManyFields, tooManyLeaves } from '../src/record-limits.js';
import type { ArrayType, Diagnostic, Expr, Shape } from '../src/types.js';
import { at, num } from './resolving.js';

it('reports a record or an array over a limit, and only then', () => {
  const problems: Diagnostic[] = [];
  const wide = (n: number): Shape => new Map(Array.from({ length: n }, (_, i) => [`f${i}`, 'number' as const]));
  const deep = (levels: number): ArrayType => (levels === 1 ? 'array' : { of: deep(levels - 1) });
  const fields = (n: number) => tooManyFields('r', { t: 'record', shape: wide(n), form: { k: 'expr', expr: num(1) }, span: at(2) }, problems);
  expect([tooManyLeaves(wide(MAX_LEAVES), at(1), problems), fields(MAX_LEAVES), tooDeep(deep(64), at(3), problems)]).toEqual([false, false, false]);
  expect(problems).toEqual([]);
  expect([tooManyLeaves(wide(2001), at(1), problems), fields(2001), tooDeep(deep(65), at(3), problems)]).toEqual([true, true, true]);
  expect(problems.map(d => `${d.span.start}: ${d.message}`)).toEqual([
    '1: this record has 2001 numeric fields in all, nested ones included (limit 2000)',
    '2: "r" would be a record with 2001 numeric fields in all, nested ones included (limit 2000); read only the fields you need',
    '3: arrays nest at most 64 deep; this one nests 65',
  ]);
});

it('counts a shared expression each time it is used, and stops past the limit', () => {
  const pair = (e: Expr): Expr => ({ kind: 'bin', op: '+', left: e, right: e, span: at(0) });
  expect(countNodes([pair(pair(num(1))), num(2)])).toBe(8);
  let big = num(1);
  for (let i = 0; i < 60; i++) big = pair(big);
  expect(countNodes([big])).toBe(MAX_RESOLVED_NODES + 1);
});
