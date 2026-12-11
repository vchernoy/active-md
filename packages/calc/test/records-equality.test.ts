/*
 * Calc records, phase 4 (#327, docs/CALC-RECORDS.md "Equality and hashing (R7)"): structural `==`
 * and `!=`. Hashing is deferred until sets or dictionaries. The describe blocks follow the
 * acceptance tests of #327; spans are asserted exactly.
 */
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, evaluate, parse, parseExpression, type Diagnostic, type Program } from '../src/index.js';
import { showSignature } from '../src/infer.js';

const program = (text: string) => parse([{ id: 'r', text }]);
const errors = (diagnostics: readonly Diagnostic[]) => diagnostics.filter(d => d.severity === 'error');
const value = (p: Program, name: string) => evaluate(p).get(name);
const num = (v: number) => ({ kind: 'value', value: v });
const values = (p: Program, ...names: string[]) => names.map(n => value(p, n));
function at(text: string, needle: string, nth = 0): number {
  let i = -1;
  for (let k = 0; k <= nth; k++) {
    i = text.indexOf(needle, i + 1);
    if (i < 0) throw new Error(`test bug: "${needle}" #${nth} not in ${JSON.stringify(text)}`);
  }
  return i;
}
function onlyError(text: string): Diagnostic {
  const errs = errors(program(text).diagnostics);
  expect(errs).toHaveLength(1);
  return errs[0]!;
}

describe('1. document', () => {
  it('compares records structurally, nested and derived ones included', () => {
    const p = program([
      'a = { x: 1, y: { z: 2 } }',
      'b = { y: { z: 2 }, x: 1 }',
      'c = a with { y: { z: 3 } }',
      'e1 = a == b', 'e2 = a == c', 'e3 = a != c', 'e4 = a != b',
      'e5 = (a with { x: 1 }) == a', 'e6 = { p: 0 } == { p: -0 }',
    ].join('\n'));
    expect(p.diagnostics).toEqual([]);
    expect(values(p, 'e1', 'e2', 'e3', 'e4', 'e5', 'e6')).toEqual([num(1), num(0), num(1), num(0), num(1), num(1)]);
  });

  it('reports different shapes and a record compared with a number, at the operator', () => {
    const shapes = 'a = { x: 1 }\nb = a == a with new { tax: 1 }';
    expect(onlyError(shapes)).toMatchObject({ name: 'b', message: 'records with different fields can\'t be compared: { x } and { x, tax }; only one has "tax"', span: { start: at(shapes, 'a =='), end: shapes.length } });
    const nested = 'a = { x: { y: 1 } }\nb = a != { x: { z: 1 } }';
    expect(onlyError(nested).message).toBe('records with different fields can\'t be compared: { x } and { x }; in "x", only one has "y"');
    const number = 'a = { x: 1 }\nb = a == 1';
    expect(onlyError(number)).toMatchObject({ message: '"a" { x } can\'t be compared with a number', span: { start: at(number, 'a ==') } });
    expect(onlyError('a = { x: 1 }\nb = 2 != a').message).toBe('"a" { x } can\'t be compared with a number');
  });

  it('keeps ordering numeric only', () => {
    expect(errors(program('a = { x: 1 }\nb = a < a').diagnostics).map(d => d.message)).toEqual([expect.stringMatching(/is a record/), expect.stringMatching(/is a record/)]);
    expect(errors(program('a = { x: 1 }\nb = a >= { x: 2 }').diagnostics).map(d => d.message)).toEqual([expect.stringMatching(/is a record/), expect.stringMatching(/is a record/)]);
  });

  it('folds a comparison of constant records and keeps one with an input live', () => {
    const p = program('input r = 1 in 0..5\na = { x: 1, y: 2 }\nk = a == { x: 1, y: 2 }\nlive = a == { x: r, y: 2 }');
    expect(p.diagnostics).toEqual([]);
    expect(p.definitions.find(d => d.name === 'k')).toMatchObject({ expr: { kind: 'num', value: 1 }, deps: new Set() });
    // a's fields are constants and fold away; only the input stays.
    expect(p.definitions.find(d => d.name === 'live')?.deps).toEqual(new Set(['r']));
    const s = createSession(p);
    expect(s.get('live')).toEqual(num(1));
    s.set('r', 2);
    expect(s.get('live')).toEqual(num(0));
  });

  it('works in if conditions, when-style bindings and input bounds', () => {
    const p = program('a = { x: 1 }\ny = if(a == { x: 1 }, 10, 20)\ninput n = 1 in 0..if(a != { x: 1 }, 3, 9)');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'y')).toEqual(num(10));
    expect(p.inputs.find(i => i.name === 'n')?.range).toEqual({ min: 0, max: 9 });
    expect(createSession(p).compile('a == { x: 1 } and 1').constant).toBe(1);
    expect(parseExpression(p, 'a == { y: 1 }').diagnostics[0]?.message).toMatch(/^records with different fields can't be compared/);
  });

  it('folds a generic comparison of constant records, so it can bound an input, directly or through a wrapper (#336)', () => {
    const same = 'fn same(a, b) { a == b }';
    const direct = program(`${same}\nok = same({ v: 1 }, { v: 1 })\ninput n = 1 in 0..same({ v: 1 }, { v: 1 })\nm = n`);
    expect(direct.diagnostics).toEqual([]);
    expect(direct.inputs.find(i => i.name === 'n')?.range).toEqual({ min: 0, max: 1 });
    expect(values(direct, 'ok', 'm')).toEqual([num(1), num(1)]);
    const wrapped = program(`${same}\nfn w(x) { same(x, { v: 1, s: { t: 2 } }) }\ninput n = 0 in 0..w({ v: 1, s: { t: 2 } }) + w({ v: 2, s: { t: 2 } })`);
    expect(wrapped.diagnostics).toEqual([]);
    expect(wrapped.inputs.find(i => i.name === 'n')?.range).toEqual({ min: 0, max: 1 });
    // An argument that depends on an input is not a constant.
    const live = 'input k = 1 in 0..5\ninput n = 1 in 0..same({ v: k }, { v: 1 })';
    expect(errors(program(`${same}\n${live}`).diagnostics)).toEqual([expect.objectContaining({ message: 'the range end depends on input "k"; input metadata must be a constant' })]);
    // A comparison too big for the budget is not folded, and the bound reports the step limit.
    let big = 'fn g(n) { x0 = { a: n }';
    for (let i = 1; i <= 40; i++) big += `; x${i} = { l: x${i - 1}, r: x${i - 1} }`;
    expect(errors(program(`${big}; x40 == x40 }\ninput n = 1 in 0..g(1)`).diagnostics).map(d => d.message)).toEqual(['the calculation took too many steps (limit 1000000)']);
    // It is tried on a budget of its own, so it doesn't use up the budget of later, unrelated bounds (#341 review).
    const later = program(`${big}; x40 == x40 }\nk = g(1)\nlim = 5\ninput m = 1 in 0..lim\ninput p = 1 in 0..lim * 2 + 1`);
    expect(errors(later.diagnostics)).toEqual([]);
    expect(later.inputs.map(i => i.range)).toEqual([{ min: 0, max: 5 }, { min: 0, max: 11 }]);
    expect(value(later, 'k')).toEqual({ kind: 'error', message: 'the calculation took too many steps (limit 1000000)' });
    // All trials of one pass share one allowance, failed ones included, so many too-big
    // comparisons cost no more than one (#341 review); later such folds are not tried. A bound
    // that is still a closed comparison is evaluated on the metadata budget instead (#346).
    const many = program(`${same}\n${big}; x40 == x40 }\n${Array.from({ length: 100 }, (_, i) => `k${i} = g(${i})`).join('\n')}\nlim = 5\ninput m = 1 in 0..lim\ninput q = 0 in 0..same({ v: 1 }, { v: 1 })`);
    expect(many.inputs.find(i => i.name === 'm')?.range).toEqual({ min: 0, max: 5 });
    expect(errors(many.diagnostics).filter(d => !/too many steps/.test(d.message)).map(d => d.message)).toEqual([]);
    expect(many.inputs.find(i => i.name === 'q')?.range).toEqual({ min: 0, max: 1 });
    // A folded comparison next to a constant name in a bound (on main: `unknown name "lim"`).
    const mixed = program(`${same}\nlim = 5\ninput m = 1 in 0..lim * same({ v: 1 }, { v: 1 })`);
    expect(mixed.diagnostics).toEqual([]);
    expect(mixed.inputs[0]?.range).toEqual({ min: 0, max: 5 });
  });
});

describe('2. functions', () => {
  it('a generic same works for numbers and records of one shape', () => {
    const p = program('fn same(x, y) { x == y }\na = same(1, 1)\nb = same({ q: 1 }, { q: 2 })\nc = same({ q: { r: 1 } }, { q: { r: 1 } })');
    expect(p.diagnostics).toEqual([]);
    expect(showSignature(p.functions!.get('same')!.signature!)).toBe('(T1, T1) -> number');
    expect(values(p, 'a', 'b', 'c')).toEqual([num(1), num(0), num(1)]);
  });

  it('rejects mismatched shapes at the argument, and inside a body at the right side', () => {
    const call = 'fn same(x, y) { x == y }\nz = same({ a: 1 }, { b: 1 })';
    expect(onlyError(call)).toMatchObject({ name: 'z', message: 'argument 2 of same has no field "a"', span: { start: at(call, '{ b') } });
    expect(onlyError('fn same(x, y) { x == y }\nz = same({ a: 1 }, 1)').message).toBe('argument 2 of same is a number, but a record { a } is needed');
    const body = 'fn f(x) { { a: x } == { b: x } }';
    expect(onlyError(body)).toMatchObject({ name: 'f', message: 'the two sides of == must have the same type: the right side has no field "a"', span: { start: at(body, '{ b') } });
  });

  it('compares every field of an open parameter, not only the ones it reads', () => {
    const p = program('fn sameKey(r, s) { r.k == s.k and r == s }\na = sameKey({ k: 1, v: 1 }, { k: 1, v: 2 })\nb = sameKey({ k: 1, v: 1 }, { k: 1, v: 1 })');
    expect(p.diagnostics).toEqual([]);
    expect(values(p, 'a', 'b')).toEqual([num(0), num(1)]);
    // A record argument compared whole is passed whole.
    const q = program('input r = 1 in 0..5\nfn eq(x) { x == { a: 1, b: 2 } }\nz = eq({ a: 1, b: r })');
    expect(q.definitions.find(d => d.name === 'z')?.deps).toEqual(new Set(['r']));
    expect(value(q, 'z')).toEqual(num(0));
  });

  it('compares derived records inside a function', () => {
    const p = program('fn older(s) { s with { age: s.age + 1 } }\nfn grew(s) { older(s) != s }\nx = grew({ age: 1, n: 2 })\nfn same(s) { (s with { age: s.age }) == s }\ny = same({ age: 1, n: 2 })');
    expect(p.diagnostics).toEqual([]);
    expect(values(p, 'x', 'y')).toEqual([num(1), num(1)]);
  });
});

describe('3. evaluation', () => {
  it('forces every field of both sides, also after a difference', () => {
    const p = program('fn f(x) { { a: x, b: 1 / (x - 1) } }\nfirst = f(1) == f(2)\nfn g(x) { { a: 1, b: 1 / x } }\nsecond = g(2) == g(0)');
    expect(errors(p.diagnostics)).toEqual([]);
    // `a` already differs, but `b` is still read, and its error names the function and the call.
    expect(value(p, 'first')).toEqual({ kind: 'error', message: 'division by zero (in f, called on line 2)', span: expect.objectContaining({ start: at('fn f(x) { { a: x, b: 1 / (x - 1) } }', '1 /') }) });
    expect(value(p, 'second')).toMatchObject({ kind: 'error', message: 'division by zero (in g, called on line 4)' });
    expect(value(program('x = { a: 1, b: 1/0 } == { a: 2, b: 1 }'), 'x')).toMatchObject({ kind: 'error', message: 'division by zero' });
  });

  it('compares a derived record without evaluating a base it doesn\'t read, like the document (#328 review)', () => {
    const fn = 'input n = 0 in 0..5\nfn f(n) { (if(1 / n, { a: 1 }, { a: 2 }) with { a: 3 }) == { a: 3 } }\nx = f(n)\nfn g(n) { (if(1 / n, { a: 1 }, { a: 2 }) with new { b: 3 }) == { a: 1, b: 3 } }\ny = g(n)';
    const doc = 'input n = 0 in 0..5\nx = (if(1 / n, { a: 1 }, { a: 2 }) with { a: 3 }) == { a: 3 }';
    expect(value(program(doc), 'x')).toEqual(num(1));
    const p = program(fn);
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'x')).toEqual(num(1));
    // A field the base supplies is read, so its error is reported, in the function.
    expect(value(p, 'y')).toMatchObject({ kind: 'error', message: 'division by zero (in g, called on line 5)' });
    // A parameter whose shape a later comparison in the body fixes: also not evaluated.
    const later = program('fn f(s) { (if(1 / 0, s, s) with { a: 3 }) == { a: 3 } }\nx = f({ a: 1 })\nfn g(s) { (if(1 / 0, s, s) with { a: 3 }) == { a: 3, b: 1 } }\ny = g({ a: 1, b: 1 })');
    expect(later.diagnostics).toEqual([]);
    expect(value(later, 'x')).toEqual(num(1));
    // `b` comes from the base, so the base is evaluated and its error reported.
    expect(value(later, 'y')).toMatchObject({ kind: 'error', message: 'division by zero (in g, called on line 4)' });
    // An open parameter's fields are only known from its value.
    const open = program('fn h(s) { (s with { a: 3 }) == s }\nz = h({ a: 3, b: 1 })\nw = h({ a: 1, b: 1 })');
    expect([value(open, 'z'), value(open, 'w')]).toEqual([num(1), num(0)]);
  });

  it('keeps a host\'s step limit when a comparison of records is prepared (#328 review)', () => {
    const run = (text: string, maxSteps: number) => evaluate(program(text), new Map(), { ...DEFAULT_LIMITS, maxSteps }).get('x');
    // { a: 1 } == { a: 1 }: three nodes, two literals' fields, one field comparison.
    expect(run('x = { a: 1 } == { a: 1 }', 5)).toEqual({ kind: 'error', message: 'the calculation took too many steps (limit 5)' });
    expect(run('x = { a: 1 } == { a: 1 }', 6)).toEqual(num(1));
    expect(run('x = { a: { b: 1, c: 2 } } == { a: { b: 1, c: 2 } }', 8)).toMatchObject({ kind: 'error' });
    // In a function the shape depends on the call: the cost is charged when the comparison runs.
    const fn = 'fn same(x, y) { x == y }\nx = same({ a: 1, b: 2 }, { a: 1, b: 2 })';
    expect(run(fn, 6)).toMatchObject({ kind: 'error', message: expect.stringMatching(/too many steps/) });
    expect(run(fn, 100)).toEqual(num(1));
    // Evaluating it takes 13 steps. Its source cost is unknown, so a definition still runs the
    // comparison; the prepared constant (used for input metadata, #336) records those same 13.
    expect(run(fn, 12)).toMatchObject({ kind: 'error', message: expect.stringMatching(/too many steps/) });
    expect(run(fn, 13)).toEqual(num(1));
    const folded = program(fn).definitions.find(d => d.name === 'x');
    expect(folded?.kind === 'value' ? folded.expr : undefined).toMatchObject({ kind: 'num', value: 1, steps: 13, sourceCost: Infinity });
    // A comparison of numbers through the same function still folds.
    const p = program('fn same(x, y) { x == y }\nx = same(1, 1)\ny = same(1, 2)');
    expect(p.definitions.map(d => d.kind === 'value' && d.expr.kind === 'num' ? d.expr.value : undefined)).toEqual([1, 0]);
  });

  it('charges a step per field and stops a doubling comparison at the step limit', () => {
    const fns = ['fn d0(r) { { a: r, b: r } }', ...Array.from({ length: 6 }, (_, i) => `fn d${i + 1}(r) { d${i}(d${i}(r)) }`)];
    const run = (line: string) => {
      const p = program([...fns, 'input n = 1 in 0..5', line].join('\n'));
      expect(p.diagnostics).toEqual([]);
      return evaluate(p, new Map(), { ...DEFAULT_LIMITS, maxSteps: 100_000 }).get('x');
    };
    expect(run('x = d1(n) == d1(n)')).toEqual(num(1));
    // 2^64 fields: stopped by the budget, not hung.
    expect(run('x = d6(n) == d6(n)')).toEqual({ kind: 'error', message: 'the calculation took too many steps (limit 100000)' });
  });
});

describe('input metadata with a comparison of records that is not folded (#346)', () => {
  const same = 'fn same(a, b) { a == b }';
  const bounds = (text: string) => program(text).inputs.map(i => i.range);

  it('is a proven constant when it evaluates within the budget, and names a defined constant correctly', () => {
    const p = program(`${same}\nlim = 5\ninput m = 1 in 0..lim * same({ v: 1 }, { v: 1 })\ninput n = 0 in 0..same({ v: 1 }, { v: 1 })`);
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs.map(i => i.range)).toEqual([{ min: 0, max: 5 }, { min: 0, max: 1 }]);
    expect(bounds(`${same}\ninput m = 0 in 0..2 * same({ v: 1 }, { v: 2 })`)).toEqual([{ min: 0, max: 0 }]);
  });

  it('reports the real error, never "unknown name" for a defined name', () => {
    let big = 'fn g(n) { x0 = { a: n }';
    for (let i = 1; i <= 40; i++) big += `; x${i} = { l: x${i - 1}, r: x${i - 1} }`;
    const text = `${big}; x40 == x40 }\nlim = 5\ninput m = 1 in 0..lim * g(1)`;
    expect(errors(program(text).diagnostics)).toEqual([expect.objectContaining({ name: 'm', message: 'the calculation took too many steps (limit 1000000)' })]);
    const div = 'fn f(x) { 1 / x }\ninput m = 1 in 0..f(0)';
    expect(errors(program(div).diagnostics)).toEqual([expect.objectContaining({ name: 'm', message: 'division by zero (in f, called on line 2)' })]);
    // Input-dependent: still the usual message.
    expect(errors(program(`${same}\ninput k = 1 in 0..5\ninput m = 1 in 0..same({ v: k }, { v: 1 })`).diagnostics).map(d => d.message))
      .toEqual(['the range end depends on input "k"; input metadata must be a constant']);
  });
});
