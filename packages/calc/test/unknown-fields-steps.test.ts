import { afterEach, describe, expect, it, vi } from 'vitest';
import { Budget } from '../src/budget.js';
import { Evaluation } from '../src/evaluation.js';
import { valueFrame } from '../src/frames.js';
import { createSession, parse } from '../src/index.js';
import { cost } from '../src/static-cost.js';
import { DEFAULT_LIMITS, type Expr } from '../src/types.js';
import type { Cell, RecordValue, Value } from '../src/values.js';
import { failure } from './evaluating.js';

const LIMIT = 1_000_000;
const list = (n: number, one: (i: number) => string, separator = ', ') => Array.from({ length: n }, (_, i) => one(i)).join(separator);
const fields = (n: number) => `{ ${list(n, i => `c${i}: 1`)} }`;
/** `p`, of which the types know no field, as `b` has an error. */
const OPEN = '(if 1 then p else b)';
const body = (source: string, before = ''): Expr => parse([{ id: 'c', text: `b = w\n${before}\nfn f(p) ${source}` }]).functions!.get('f')!.body;

/** Evaluates the body of a function of `p`, a record of `size` fields that are 7: the steps, and how often a field is looked up in a record. */
function run(source: string, size = 1, before = '') {
  const fn = body(source, before), names = Array.from({ length: size }, (_, i) => `a${i}`), budget = new Budget(LIMIT);
  const cells = new Map<string, Cell>(names.map(name => [name, { expr: fn, frame: undefined, value: 7 }]));
  const cell = vi.fn((name: string) => cells.get(name)), inSet = vi.spyOn(Set.prototype, 'has');
  const p: RecordValue = { cell, names: () => [...names] };
  const result = new Evaluation(() => undefined, budget).evaluate(fn, valueFrame(new Map([['p', fn]]), new Map<string, Value>([['p', p]]), undefined));
  return { result, steps: LIMIT - budget.own(), lookups: cell.mock.calls.length + inSet.mock.calls.length };
}
afterEach(() => { vi.restoreAllMocks(); });

describe('the work of a with whose fields the types do not know (#964)', () => {
  it('is a step for each field of the right side, which evaluation checks', () => {
    const steps = (n: number) => run(`(${OPEN} with new ${fields(n)}).a0`).steps;
    expect([steps(11) - steps(1), steps(50) - steps(1)]).toEqual([10, 49]);
    const same = (size: number) => run(`{ t = ${OPEN}; r = t${' with t'.repeat(20)}; r.a0 }`, size).steps;
    expect(same(41) - same(1)).toBe(20 * 40);
    // The types know these fields: they take no step, as in every document without an error.
    const known = (n: number) => run(`{ t = { a: p } with new ${fields(n)}; r = [t]; r[0].a.a0 }`).steps;
    expect(known(50)).toBe(known(1));
  });

  it('is in the most steps that an expression can take, if the number of fields is known', () => {
    const most = (base: string, n: number) => cost(body(`[${base} with new ${fields(n)}][0].c0`));
    // For each field, its value, and a step to check it.
    expect([most('{ a: 1 }', 9) - most('{ a: 1 }', 1), most(OPEN, 9) - most(OPEN, 1)]).toEqual([8, 16]);
    expect(cost(body(`[${OPEN} with ${OPEN}][0].a`))).toBe(Infinity);
  });

  it.each([
    ['both sides the same value', 't$ with t$', 't16.a0'],
    ['the same, for a field that is not there yet', 't$ with t$', '(t16 with new { c: 7 }).c'],
    ['the same on the right of a value with another field', 't$ with t$', `((${OPEN} with new { c: 7 }) with t16).c`],
    ['the same, compared', 't$ with t$', 't16 == t16'],
    ['a field at a time', 't$ with { a0: 7 }', '(t16 with t16).a1'],
  ])('is not more than the steps in a chain of locals: %s', (_what, next, last) => {
    const { result, steps, lookups } = run(`{ t0 = ${OPEN}; ${list(16, i => `t${i + 1} = ${next.replaceAll('$', `${i}`)}`, '; ')}; ${last} }`, 100);
    expect([1, 7]).toContain(result);
    expect(lookups).toBeLessThan(3 * steps);
  });

  it('is not more than the steps where the base was made by a long chain of known fields', () => {
    const chain = `{ t0 = { a: 7 } with new ${fields(50)}; ${list(40, i => `t${i + 1} = t${i} with { a: 7 }`, '; ')}; ${list(10, () => 'check(t40).a', ' + ')} }`;
    const { result, steps, lookups } = run(chain, 1, `fn check(p) ${OPEN} with ${fields(50)}`);
    expect(result).toBe(70);
    expect(lookups).toBeLessThan(3 * steps);
  });

  it('ends at the limit of steps', () => {
    const text = `b = w\nfn f(p) { t = ${OPEN}${list(20, i => ` with new { ${list(10, j => `c${i}_${j}: p.a`)} }`, '')}; r = t${' with t'.repeat(150)}; r.a }\nu = f({ a: 1 })`;
    const u = (maxSteps: number) => createSession(parse([{ id: 'c', text }]), { ...DEFAULT_LIMITS, maxSteps }).get('u');
    expect(u(40_000)).toEqual({ kind: 'value', value: 1 });
    expect(u(30_000)).toMatchObject({ kind: 'error', message: expect.stringContaining('took too many steps (limit 30000)') });
  });

  it('== on them compares the fields in any order, and says when they are others', () => {
    const equal = (right: string) => run(`(${OPEN} with new { x: 1, y: 2 }) == ${right}`);
    expect([equal(`(${OPEN} with new { x: 1, y: 2 })`).result, equal(`(${OPEN} with new { y: 2, x: 1 })`).result, equal(`(${OPEN} with new { y: 1, x: 1 })`).result]).toEqual([1, 1, 0]);
    expect(failure(() => equal(`(${OPEN} with new { x: 1, z: 2 })`))).toContain("records with different fields can't be compared");
  });
});
