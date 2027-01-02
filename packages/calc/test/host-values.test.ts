import { describe, expect, it } from 'vitest';
import { Budget } from '../src/budget.js';
import { accountText, fromInput, hostValue } from '../src/host-values.js';
import { MAX_HOST_ITEMS, MAX_STRING_RESULT_BYTES } from '../src/types.js';
import { NONE, type Value } from '../src/values.js';
import { evaluating, expression, failure, plain } from './evaluating.js';
import { ref } from './resolving.js';

const at = ref('x');

describe('a value of an input, for the evaluator', () => {
  it('shares an array of numbers, and copies records and the arrays around them for a step each', () => {
    const { cx, budget } = evaluating();
    const xs = Object.freeze([1, 2, 3]);
    expect(fromInput(xs, at, budget)).toEqual({ items: xs });
    expect((fromInput(xs, at, budget) as { items: unknown }).items).toBe(xs);
    expect([fromInput('a', at, budget), fromInput(2, at, budget), budget.own()]).toEqual(['a', 2, 10_000]);
    const rows = [{ a: 1, t: { s: 'x' } }, { a: 2, t: { s: 'y' } }];
    expect(plain(fromInput(rows, at, budget), cx)).toEqual(rows);
    expect([budget.own(), budget.nesting()]).toEqual([10_000 - 2 - 2 * 3, 0]);
  });

  it('nests like any value', () => {
    expect(failure(() => fromInput([[['a']]], at, new Budget(100, 2)))).toBe('the calculation is nested too deeply (limit 2)');
  });
});

describe('a value for a host', () => {
  const result = (source: string, count: Parameters<typeof hostValue>[4] = { n: 0, bytes: 0 }) => {
    const { cx, budget } = evaluating({ k: 1, m: 2, w: 'é' });
    const e = expression(`[${source}]`), { items } = cx.evaluate(e) as { items: readonly Value[] };
    const before = budget.own();
    return { value: hostValue(items[0]!, 'rows[3]', e, cx, count), steps: before - budget.own(), count };
  };

  it('is frozen and written in full, with null for a missing number', () => {
    const { value } = result('{ a: k, t: { s: w }, xs: [1, none] }');
    expect(value).toEqual({ a: 1, t: { s: 'é' }, xs: [1, null] });
    const { t, xs } = value as Record<string, object>;
    expect([value, t, xs].every(Object.isFrozen)).toBe(true);
  });

  it('keeps a field that is named like a member of every object its own', () => {
    expect(Object.entries(result('{ toString: 1, __proto__: 2 }').value as object)).toEqual([['toString', 1], ['__proto__', 2]]);
  });

  it('counts each node and each byte of text, a shared part each time', () => {
    const { count, steps } = result('{ r = { s: w }; { a: r, b: r } }');
    // The record, its two fields, and for each of them the record in it, its field and the text.
    expect(count).toEqual({ n: 1 + 2 * (1 + 1 + 1 + 1), bytes: 4 });
    // The same, the bytes, and what is evaluated: `r` twice, its record with one field, and `w` once.
    expect(steps).toBe(count.n + count.bytes + 2 + 2 + 1);
  });

  it('has the error of the field at its place', () => {
    expect(failure(() => result('{ a: 1, t: [{ b: 1 / (k - 1) }] }'))).toBe('rows[3].t[0].b: division by zero');
  });

  it('must not be too large', () => {
    expect(failure(() => result('{ a: 1 }', { n: MAX_HOST_ITEMS - 2, bytes: 0 }))).toBe('the array is too large to show: more than 100000 numbers, records and fields');
    expect(failure(() => result('{ s: w }', { n: 0, bytes: MAX_STRING_RESULT_BYTES - 1 }))).toBe('the result has too much text (limit 262144 UTF-8 bytes)');
    expect(accountText('é', at, new Budget(10), MAX_STRING_RESULT_BYTES - 2)).toBe(2);
  });

  it('needs every number where it is written to inputs', () => {
    const { cx } = evaluating();
    expect(failure(() => hostValue(NONE, 'apply.a', at, cx, { n: 0, bytes: 0, present: true }))).toBe('apply.a is missing, and an input needs a value');
  });
});
