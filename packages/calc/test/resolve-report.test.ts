import { expect, it } from 'vitest';
import { asNumber } from '../src/as-number.js';
import { countNodes, MAX_LEAVES, MAX_RESOLVED_NODES, tooDeep, tooManyFields, tooManyLeaves } from '../src/record-limits.js';
import { createReport } from '../src/resolve-report.js';
import { ofType } from '../src/resolved.js';
import type { Type } from '../src/shapes.js';
import type { ArrayType, Diagnostic, Expr, Shape } from '../src/types.js';
import { at, num, ref, shape } from './resolving.js';

it('keeps errors and warnings in order, and goes back to a mark', () => {
  const report = createReport();
  report.warn(at(1), 'first');
  const mark = report.mark();
  report.warn(at(2), 'second');
  expect(report.failedSince(mark)).toBe(false);
  expect(report.fail(at(3), 'wrong', at(0))).toEqual({ t: 'unknown', expr: num(0) });
  expect(report.failedSince(mark)).toBe(true);
  expect(report.problems).toEqual([{ severity: 'error', span: at(3), message: 'wrong' }]);
  report.rewind(mark);
  expect([report.problems, report.warnings.map(d => d.message)]).toEqual([[], ['first']]);
});

it('takes a number, and says what to do with another value', () => {
  const problems: Diagnostic[] = [];
  const use = (type: Type, e: Expr = ref('v', 4)) => asNumber(ofType(type, e), problems);
  expect([use('number'), use('unknown')]).toEqual([ref('v', 4), ref('v', 4)]);
  expect(problems).toEqual([]);
  const row = shape({ x: 'number', y: 'number' });
  for (const type of ['string', 'strings', 'array', { rows: row }, { of: 'array' }, { of: { of: 'array' } }, row] as const) expect(use(type)).toEqual(num(0, 4));
  use('array', num(1, 9));
  asNumber({ t: 'record', shape: row, form: { k: 'ref', name: 'r' }, span: at(5), label: 'r' }, problems);
  asNumber(ofType('string', ref('s')), problems, 'not here');
  expect(problems.map(d => `${d.span.start}: ${d.message}`)).toEqual([
    '4: a number is needed here; this is a string',
    '4: a number is needed here; this is an array of strings',
    '4: "v" is an array; use sum(v), len(v), mean(v), min(v) or max(v) to get a number from it',
    '4: "v" is an array of records { x, y }; use len(v), or a column, such as sum(for r in v do r.x)',
    '4: "v" is an array of arrays of numbers; use len(v), or reduce each element, such as sum(for row in v do sum(row))',
    '4: "v" is an array of arrays of arrays of numbers; use len(v), or reduce each element, such as sum(for row in v do len(row))',
    '4: this is a record { x, y }; use one of its fields, such as .x',
    '9: this is an array; use sum(…), len(…), mean(…), min(…) or max(…) to get a number from it',
    '5: "r" is a record { x, y }; use a field, such as r.x',
    '0: not here',
  ]);
});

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
