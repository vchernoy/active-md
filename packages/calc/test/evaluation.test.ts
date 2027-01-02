import { describe, expect, it } from 'vitest';
import { Budget } from '../src/budget.js';
import type { Evaluation } from '../src/evaluation.js';
import { force } from '../src/evaluate-records.js';
import type { Expr } from '../src/types.js';
import type { ArrayValue, RecordValue } from '../src/values.js';
import { evaluating, expression, failure, plain, span } from './evaluating.js';
import { num, ref, str } from './resolving.js';

const names = { k: 1, m: 2, w: 'a' };
/** What `source` gives, the names that it read, and its steps. `text`: the document before it. */
function evaluated(source: string, text = '', given: Record<string, number | string | 'error'> = names) {
  const { cx, budget, reads } = evaluating(given);
  const e = expression(source, text);
  return { value: plain(cx.evaluate(e), cx), reads, steps: 10_000 - budget.own() };
}
const fails = (e: Expr, given: Record<string, number | string | 'error'> = names) => failure(() => { const { cx } = evaluating(given); plain(cx.evaluate(e), cx); });
const array = (...items: Expr[]): Expr => ({ kind: 'array', items, span });
const call = (fn: string, ...args: Expr[]): Expr => ({ kind: 'call', fn, args, span });
const field = (of: Expr, name: string): Expr => ({ kind: 'field', of, name, nameSpan: span, span });

describe('what an expression evaluates', () => {
  it.each<[string, unknown, string[]]>([
    // Only the side that is taken, and what decides it.
    ['if k then m else w2', 2, ['k', 'm']], ['if k > 1 then m else if k then 3 else m', 3, ['k', 'k']],
    ['k and m', 1, ['k', 'm']], ['(k > 1) and m', 0, ['k']], ['k or m', 1, ['k']], ['k ?? m', 1, ['k']], ['none ?? m', 2, ['m']],
    // `in` ends at the first match.
    ['k in [m, k, m]', 1, ['k', 'm', 'k', 'm']], ['m in xs', 0, ['m', 'k', 'k']],
    // A local, an argument and a field: when they are read, and once.
    ['{ a = k; b = m; a + a }', 2, ['k']], ['f(k, m)', 2, ['k']], ['{ a: k, b: m }.b', 2, ['m']], ['{ r = { a: k, b: m }; r.a + r.a }', 2, ['k']],
    ['({ a: k, b: m } with { b: 7 }).b', 7, []], ['({ a: k, b: m } with { b: 7 }).a', 1, ['k']],
    // A document array is evaluated once in a pass.
    ['xs[0] + xs[1]', 2, ['k', 'k']],
  ])('%s', (source, value, reads) => {
    const text = 'xs = [k, k]\nfn f(a, b) a + a\nw2 = 9';
    const got = evaluated(source, text, { ...names, w2: 9 });
    expect([got.value, got.reads]).toEqual([value, reads]);
  });

  it.each<[string, unknown]>([
    ['[{ a: k, t: { b: [m, none] } }]', [{ a: 1, t: { b: [2, null] } }]], ['[{ a: k, b: m } with new { c: w }]', [{ a: 1, b: 2, c: 'a' }]],
    ['for x in range(1, 4) if x != m do x * 10', [10, 30, 40]], ['for x in [1, 2, 3] do if x > 1 then x', [2, 3]],
    ['scan s = k for x in [1, 2] do s + x', [2, 4]], ['fold s = k for x in [] do s + x', 1],
    ['[sum([1, 2]), len([1, 2]), mean([1, 2]), all([1, 0]), any([1, 0]), min([3, 1]), max([3, 1]), max(3, 1), min(4)]', [3, 2, 1.5, 0, 1, 1, 3, 3, 4]],
    ['[isNone(none), isNone(k), abs(none) ?? 5]', [1, 0, 5]], ['join(w, text(m / 3, "fixed:2"), "é")', 'a0.67é'], ['range(3, 1)', []],
    ['{ a: k, b: [1, 2] } == { a: 1, b: [1, 2] }', 1], ['[1, 2] != [1, 2, 3]', 1], ['w == "a"', 1], ['-k ^ 2', -1], ['not k', 0], ['pi > 3', 1],
  ])('%s', (source, value) => { expect(evaluated(source).value).toEqual(value); });

  it.each<[string, number]>([
    ['k', 1], ['k + m', 3], ['[k, m]', 5], ['range(1, 50)', 53], ['sum(range(1, 50))', 104], ['w == "abc"', 7], ['{ a: k } == { a: m }', 6], ['text(k, "int")', 53],
    ['for x in [1, 2] do x', 10], ['{ a = k; a }', 3],
  ])('%s takes %i steps', (source, steps) => { expect(evaluated(source).steps).toBe(steps); });
});

describe('errors of trees that no document gives', () => {
  it.each<[string, Expr, string]>([
    ['an unknown name', ref('z'), 'unknown name "z"'], ['a name with an error', ref('bad'), 'depends on an error in bad'],
    ['an unknown function', call('nope', num(1)), 'unknown function "nope"'], ['a function with an error', call('bad', num(1)), 'depends on an error in bad'],
    ['too many arguments', call('sum', array(), array()), 'unknown function "sum"'], ['text without a format', call('text', num(1)), 'unknown function "text"'], ['a format that is no text', call('text', num(1), num(2)), 'unknown function "text"'],
    ['numbers joined', call('join', str('a'), num(1)), 'join takes strings'],
    ['a number as a record', field(num(1), 'a'), 'this is a number, not a record, so it has no field "a"'], ['a string as a record', field(str('s'), 'a'), 'this is a string, not a record, so it has no field "a"'],
    ['an array as a record', field(array(), 'a'), 'this is an array, not a record, so it has no field "a"'],
    ['a number in a record pattern', field({ kind: 'with', base: num(1), rec: num(2), add: false, opSpan: span, span }, 'a'), 'this is not a record'],
    ['an array of an error', { kind: 'arrayRef', name: 'xs', cell: {}, span }, 'depends on an error in xs'],
    ['an index with a part', { kind: 'index', of: array(num(1)), index: num(.5), span }, 'an index must be a whole number, got 0.5'],
    ['an index after the end', { kind: 'index', of: array(num(1)), index: num(1), span }, 'index 1 is outside the array: it has 1 element, indexes 0 to 0'],
    ['an index of nothing', { kind: 'index', of: array(), index: num(0), span }, 'index 0 is outside the array: it is empty'],
    ['a record compared with a number', { kind: 'bin', op: '==', left: { kind: 'record', fields: [], span }, right: num(1), span }, "a record can't be compared with a number"],
    ['an array compared with a number', { kind: 'bin', op: '==', left: array(), right: num(1), span }, 'an array can only be compared with an array'],
    ['a string compared with a number', { kind: 'bin', op: '!=', left: str('a'), right: num(1), span }, 'a string can only be compared with a string'],
    ['a missing number compared', { kind: 'bin', op: '==', left: { kind: 'none', span }, right: num(1), span }, "a missing number can't be compared; use isNone(…) or ?? first"],
    ['a mean of nothing', call('mean', array()), 'mean of an empty array'], ['a range with a part', call('range', num(1), num(2.5)), 'range needs whole numbers, got 1 and 2.5'],
    ['a long range', call('range', num(1), num(10_001)), 'range(1, 10001) would have 10001 elements (limit 10000)'],
  ])('%s', (_, e, message) => { expect(fails(e, { ...names, bad: 'error' })).toBe(message); });

  it('a call with another number of arguments than the function has', () => {
    const e = expression('f(1, 2)', 'fn f(a, b) a + b') as Extract<Expr, { kind: 'call' }>;
    expect(fails({ ...e, args: [num(1)] })).toBe('f takes 2 arguments, got 1');
  });

  it('of two locals with one name, the first counts', () => {
    const def = (name: string, e: Expr) => ({ name, nameSpan: span, expr: e, span });
    const { cx } = evaluating();
    expect(cx.evaluate({ kind: 'block', defs: [def('a', num(1)), def('a', num(2))], result: ref('a'), span })).toBe(1);
  });
});

describe('a function', () => {
  it('sees its parameters and document names, not the locals of the caller', () => {
    expect(evaluated('{ m = 5; f(m) }', 'fn f(a) a * 10 + m').value).toBe(52);
  });

  it('is named with an error in its body, also when a lazy field is read after the call, and not with an error in an argument', () => {
    const text = 'fn f(a) { q: 1 / a, r: a }';
    expect(fails(expression('f(k - 1).q', text))).toBe('division by zero (in f, called on line 5)');
    expect(fails(expression('f(1 / (k - 1)).r', text))).toBe('division by zero');
  });
});

describe('the state of a loop', () => {
  const state = (source: string) => { const { cx, budget, reads } = evaluating(names); const [value] = (cx.evaluate(expression(`[${source}]`)) as ArrayValue).items; return { budget, reads, value: value as RecordValue }; };

  it('has every field evaluated after each step, whether it is read or not', () => {
    const { value, reads } = state('fold s = { a: 0, b: k } for x in [1, 2] do { a: s.a + x, b: m }');
    expect(reads).toEqual(['k', 'm', 'm']);
    expect([value.cell('a')!.value, value.cell('b')!.value]).toEqual([3, 2]);
  });

  it('costs a step for each field copied, and nothing when a step gives the state back', () => {
    const steps = (body: string, n: number) => 10_000 - state(`fold s = { a: 0, b: 1 } for x in range(1, ${n}) do ${body}`).budget.own();
    /** The steps of each element: one for the range, one for the loop, and those of the body. */
    const each = (body: string) => (steps(body, 200) - steps(body, 100)) / 100;
    expect(each('s')).toBe(1 + 1 + 1);
    expect(each('{ a: 1, b: 2 }')).toBe(1 + 1 + 1 + 2 + 2);
  });

  it('has the error of a field with the path to it, records in arrays included', () => {
    const error = (source: string) => fails(expression(source));
    expect(error('(fold s = { a: 1, t: { b: 1 } } for x in [1, 0] do { a: 1, t: { b: 1 / (x * k) } }).a')).toBe('the state of fold, field t.b: division by zero');
    expect(error('scan s = [{ v: 1 }] for x in [0] do [{ v: 1 / (x * k) }]')).toBe('the state of scan, field [0].v: division by zero');
  });
});

describe('a field', () => {
  it('that failed when its row was finished keeps that error', () => {
    const { cx } = evaluating();
    const failed = (() => { try { cx.evaluate(ref('z')); } catch (e) { return e; } return undefined; })() as never;
    expect(failure(() => force({ expr: num(1), frame: undefined, failed }, cx))).toBe('unknown name "z"');
  });
});

describe('document arrays read by input metadata', () => {
  /** Arrays `a0`, `a1`, …, each read by the next. */
  const chain = (n: number): Expr => { let e: Expr = array(ref('z')); for (let i = 0; i < n; i++) e = { kind: 'arrayRef', name: `a${i}`, cell: { expr: i ? array({ kind: 'index', of: e, index: num(0), span }) : e }, span }; return e; };
  const run = (cx: Evaluation, e: Expr) => failure(() => cx.evaluate(e));

  it('fail once: what reads them again gets the same error for a step', () => {
    const { cx, budget, reads } = evaluating({}, Budget.metadata(1000, 100));
    const e = chain(3);
    expect(run(cx, e)).toBe('unknown name "z"');
    const before = budget.own();
    expect(run(cx, e)).toBe('unknown name "z"');
    expect([before - budget.own(), reads]).toEqual([1, ['z']]);
  });

  it('are tried again where less is nested around them', () => {
    const { cx } = evaluating({ z: 4 }, Budget.metadata(1000, 9));
    const e = chain(3);
    expect(run(cx, { kind: 'neg', arg: { kind: 'index', of: array(array({ kind: 'index', of: e, index: num(0), span })), index: num(0), span }, span })).toBe('the calculation is nested too deeply (limit 9)');
    expect(plain(cx.evaluate(e), cx)).toEqual([4]);
  });
});
