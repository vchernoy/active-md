import { expect, it } from 'vitest';
import { asNumber } from '../src/as-number.js';
import { ofType } from '../src/resolved.js';
import type { Type } from '../src/shapes.js';
import type { Diagnostic, Expr } from '../src/types.js';
import { at, num, ref, shape } from './resolving.js';

it('takes a number, and says what to do with another value', () => {
  const problems: Diagnostic[] = [];
  const use = (type: Type, e: Expr = ref('v', 4)) => asNumber(ofType(type, e), problems);
  expect([use('number'), use('unknown')]).toEqual([ref('v', 4), ref('v', 4)]);
  expect(problems).toEqual([]);
  const row = shape({ x: 'number', y: 'number' });
  for (const type of ['string', 'strings', 'array', { rows: row }, { of: 'array' }, { of: { of: 'array' } }, row] as const) expect(use(type)).toEqual(num(0, 4));
  use('array', num(1, 9));
  asNumber({ t: 'record', shape: row, form: { k: 'ref', name: 'r', shape: row }, span: at(5), label: 'r' }, problems);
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
