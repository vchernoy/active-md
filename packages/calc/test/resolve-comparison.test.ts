import { describe, expect, it } from 'vitest';
import { createComparisons } from '../src/resolve-comparison.js';
import { ofType, type Resolved } from '../src/resolved.js';
import type { Type } from '../src/shapes.js';
import type { Expr } from '../src/types.js';
import { at, none, num, ref, resolving, shape } from './resolving.js';

type Binary = Extract<Expr, { kind: 'bin' }>;
const a = shape({ x: 'number' }), b = shape({ y: 'number' });
const binary = (op: '==' | '!=' | 'in', left: Expr = ref('l', 1), right: Expr = ref('r', 2), start = 0): Binary => ({ kind: 'bin', op, left, right, span: at(start) });
const array = (n: number, start = 0): Expr => ({ kind: 'array', items: Array.from({ length: n }, (_, i) => num(i)), span: at(start) });
const arrays = (...sizes: number[]): Expr => ({ kind: 'array', items: sizes.map(n => array(n)), span: at(0) });

/** Resolves `op` between values of two types, or between two given values. */
function check(op: '==' | '!=' | 'in', left: Type | Resolved, right: Type | Resolved, e = binary(op)) {
  const { scope, report, messages } = resolving({}, { lengths: () => 3 });
  const comparisons = createComparisons(scope, report);
  const value = (v: Type | Resolved, at: Expr): Resolved => (typeof v === 'object' && 't' in v ? v : ofType(v, at));
  const result = comparisons[op === 'in' ? 'membership' : 'equality'](e, value(left, e.left), value(right, e.right));
  return { type: result.t, expr: (result as { expr: Expr }).expr, messages: messages() };
}

describe('== and !=', () => {
  it('charges what comparing the two values costs', () => {
    expect(check('==', 'number', 'unknown')).toEqual({ type: 'number', expr: binary('=='), messages: [] });
    expect(check('!=', a, a).expr).toMatchObject({ compareSteps: 1 });
    expect(check('==', 'string', 'string').expr).toMatchObject({ compareSteps: Infinity });
    expect(check('==', { rows: a }, 'empty').expr).toMatchObject({ compareSteps: 1, compareArrays: true });
  });

  it('says nothing more about a value with an error', () => {
    for (const type of ['string', 'array', a] as const) expect(check('==', type, 'unknown')).toMatchObject({ type: 'unknown', messages: [] });
  });

  it('refuses two values that are never of one type', () => {
    const problem = (left: Type, right: Type) => { const r = check('==', left, right); expect([r.type, r.expr]).toEqual(['unknown', num(0)]); return r.messages; };
    expect(problem('string', 'number')).toEqual(['0: a string can\'t be compared with a number']);
    expect(problem('array', a)).toEqual(['0: an array can\'t be compared with a record { x }']);
    expect(problem('array', 'strings')).toEqual(['0: arrays of different element types can\'t be compared: an array and an array of strings']);
    expect(problem({ rows: a }, { rows: b })).toEqual(['0: arrays of records with different fields can\'t be compared: { x } and { y }; only one has "x"']);
    expect(problem(a, 'number')).toEqual(['0: a record { x } can\'t be compared with a number']);
    expect(problem(a, shape({ x: 'string' }))).toEqual(['0: records of different types can\'t be compared; "x" is a number in one and a string in the other']);
  });

  it('points at a none beside something that is never missing', () => {
    expect(check('==', 'number', 'string', binary('==', none(5))).messages).toEqual(['5: none stands for a missing number, so it can\'t take the place of a string']);
    expect(check('==', a, 'number', binary('==', ref('l'), none(6))).messages).toEqual(['6: none stands for a missing number, so it can\'t take the place of a record { x }']);
    expect(check('==', 'number', 'number', binary('==', none(5))).messages).toEqual([]);
  });

  it('warns when the lengths in the text decide', () => {
    expect(check('==', 'array', 'array', binary('==', array(1), ref('xs'))).messages).toEqual(['0: always 0: the left side has 1 element, xs has 3']);
    expect(check('!=', 'array', 'array', binary('!=', ref('xs'), array(2))).messages).toEqual(['0: always 1: xs has 3 elements, the right side has 2']);
    expect(check('==', 'array', 'array', binary('==', array(3), ref('xs'))).messages).toEqual([]);
  });
});

describe('in', () => {
  it('needs an array, whose elements are of the left side’s type', () => {
    expect(check('in', 'number', a).messages).toEqual(['2: in needs an array on the right, such as [1, 2, 3] or a checkbox group\'s input; this is a record { x }']);
    expect(check('in', 'array', 'array').messages).toEqual(['0: "in" compares an array with an array of numbers; the types can never be equal']);
    expect(check('in', a, { rows: b }).messages).toEqual(['0: "in" compares a record { x } with an array of records { y }; the types can never be equal; only one has "x"']);
    expect(check('in', 'string', { of: 'array' }).messages).toEqual(['0: "in" compares a string with an array of arrays; the types can never be equal']);
    expect(check('in', 'unknown', 'array')).toMatchObject({ type: 'unknown', messages: [] });
    expect(check('in', 'number', 'unknown')).toMatchObject({ type: 'unknown', messages: [] });
  });

  it('takes any value in []', () => {
    for (const type of ['number', 'string', a, 'array', { of: 'strings' }] as const) expect(check('in', type, 'empty')).toMatchObject({ type: 'number', messages: [] });
  });

  it('warns when no element has the left side’s length, the other way round under not', () => {
    const warn = (e: Binary, negate?: Binary) => {
      const { scope, report, messages } = resolving();
      const comparisons = createComparisons(scope, report);
      if (negate) comparisons.negated(negate, at(9));
      comparisons.membership(e, ofType('array', e.left), ofType({ of: 'array' }, e.right));
      return messages();
    };
    const e = binary('in', array(1), arrays(2, 2));
    expect(warn(e)).toEqual(['0: always 0: the left side has 1 element, every element of the array has 2']);
    expect(warn(e, e)).toEqual(['9: always 1: the left side has 1 element, every element of the array has 2']);
    expect(warn(e, binary('in'))).toEqual(warn(e));
    expect(warn(binary('in', array(2), arrays(1, 3)))).toEqual(['0: always 0: the left side has 2 elements, no element of the array has 2']);
    expect(warn(binary('in', array(2), arrays(1, 2)))).toEqual([]);
    expect(warn(binary('in', array(2), arrays()))).toEqual([]);
  });
});
