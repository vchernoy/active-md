/*
 * Record state for fold and scan (#482, docs/CALC-NESTED.md milestone 2): the state is a number or
 * a record with the same fields at every step. Sources that are arrays of records (milestone 4a)
 * are tested in loop-record-sources.test.ts.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, parse, type Program } from '../src/index.js';

const program = (text: string) => parse([{ id: 'b', text }]);
const num = (value: number) => ({ kind: 'value', value });
const errors = (p: Program) => p.diagnostics.filter(d => d.severity === 'error');
/** `v = <text>` after `prelude`, expecting no diagnostics. */
function v(text: string, prelude = ''): unknown {
  const p = program(`${prelude}${prelude ? '\n' : ''}v = ${text}`);
  expect(p.diagnostics, text).toEqual([]);
  return createSession(p).get('v');
}
/** The only error of `text`, with its position. */
function onlyError(text: string) {
  const found = errors(program(text));
  expect(found, text).toHaveLength(1);
  return { message: found[0]!.message, line: found[0]!.span.line, column: found[0]!.span.column };
}

const GROW = 'input r = 5 in 0..20\ns0 = { b: 100, n: 0 }';

describe('record state: scan', () => {
  it('gives the states after each element, without the initial one', () => {
    const p = program(`${GROW}\nys = scan y = s0 for i in range(1, 3) do { b: y.b * (1 + r / 100), n: y.n + 1 }`);
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(s.get('ys')).toEqual({ kind: 'array', element: 'record', items: [{ b: 105, n: 1 }, { b: 110.25, n: 2 }, { b: 115.7625, n: 3 }] });
    s.set('r', 10);
    expect((s.get('ys') as unknown as { items: { n: number }[] }).items.map(x => x.n)).toEqual([1, 2, 3]);
  });

  it('is an array of records: index, for, len, ==, in', () => {
    const ys = 'ys = scan y = { a: 1 } for i in [1, 2, 3] do { a: y.a + i }';
    expect(v('ys[2].a', ys)).toEqual(num(7));
    expect(v('len(ys)', ys)).toEqual(num(3));
    expect(v('sum(for y in ys do y.a)', ys)).toEqual(num(13));
    expect(v('ys == [{ a: 2 }, { a: 4 }, { a: 7 }]', ys)).toEqual(num(1));
    expect(v('{ a: 4 } in ys', ys)).toEqual(num(1));
  });

  it('over an empty array is an empty array of records', () => {
    const p = program('ys = scan y = { a: 1 } for i in [] do y');
    expect(p.diagnostics).toEqual([]);
    expect(createSession(p).get('ys')).toEqual({ kind: 'array', element: 'record', items: [] });
  });

  it('takes nested records, with, if and function steps', () => {
    expect(v('(scan y = { a: { b: 1 }, c: 0 } for i in [1, 2] do { a: { b: y.a.b * 2 }, c: y.c + i })[1].a.b')).toEqual(num(4));
    expect(v('(scan y = { a: 1, b: 5 } for i in [1, 2] do y with { a: y.a + i })[1].a')).toEqual(num(4));
    expect(v('(scan y = { a: 1, b: 2 } for i in [1, 2, 3] do if k then { a: y.b, b: y.a } else y)[2].a', 'input k = 1 in 0..1')).toEqual(num(2));
    expect(v('ys[3].b', 'fn step(y, i) { b: y.b + i, c: y.c }\nys = scan y = { b: 0, c: 1 } for i in range(1, 4) do step(y, i)')).toEqual(num(10));
    expect(v('{ p = scan y = { a: 1 } for i in [1, 2] do { a: y.a + i }; p[1].a }')).toEqual(num(4));
  });
});

describe('record state: fold', () => {
  it('gives the final state, a record read by field', () => {
    const f = `${GROW}\nf = fold y = s0 for i in range(1, 3) do { b: y.b * (1 + r / 100), n: y.n + 1 }`;
    expect(v('f.b', f)).toEqual(num(115.7625));
    expect(v('f.n', f)).toEqual(num(3));
    expect(v('(fold y = { a: 1 } for i in [1, 2] do y with { a: y.a * 10 }).a')).toEqual(num(100));
  });

  it('computes a document fold once for all of its fields (#514 review)', () => {
    // Three steps of two fields fit 75 steps only if f.a and f.b share one evaluation of the fold.
    const limits = { ...DEFAULT_LIMITS, maxSteps: 75 };
    const p = parse([{ id: 'b', text: 'input k = 0 in 0..10\nf = fold y = { a: k, b: 5 } for i in [1, 2, 3] do { a: y.a + 1, b: y.b }' }], limits);
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p, limits);
    expect([s.get('f.a'), s.get('f.b')]).toEqual([num(3), num(5)]);
    s.set('k', 4);
    expect([s.get('f.a'), s.get('f.b')]).toEqual([num(7), num(5)]);
  });

  it('over an empty array gives the initial value', () => {
    expect(v('f.a', 'f = fold y = { a: 5 } for i in [] do { a: y.a + 1 }')).toEqual(num(5));
  });

  it('reads document records and names outside the loop', () => {
    expect(v('f.a', 's = { a: 1 }\nf = fold y = s for i in [1, 2] do { a: y.a + s.a }')).toEqual(num(3));
  });
});

describe('record state: long loops and errors at run time', () => {
  it('runs 10,000 steps without growing the stack', () => {
    expect(v('f.a', 'f = fold y = { a: 1, b: { c: 2 } } for i in range(1, 10000) do { a: y.a + 1, b: { c: y.b.c } }')).toEqual(num(10001));
    expect(v('ys[len(ys) - 1].a', 'ys = scan y = { a: 1, b: 2 } for i in range(1, 10000) do { a: y.a + 1, b: y.b }')).toEqual(num(10001));
  });

  it('runs 10,000 steps of with, also through a function whose parameter is open (#514 review)', () => {
    // The step derives from the state; each state is a plain record, not one more wrapper around the last.
    expect(v('f.a + f.b', 'fn next(y) y with { a: y.a + 1 }\nf = fold y = { a: 0, b: 5 } for i in range(1, 10000) do next(y)')).toEqual(num(10005));
    expect(v('ys[9999].a', 'fn next(y) y with { a: y.a + 1 }\nys = scan y = { a: 0, b: 5 } for i in range(1, 10000) do next(y)')).toEqual(num(10000));
    expect(v('f.b.c + f.a', 'f = fold y = { a: 0, b: { c: 5 } } for i in range(1, 10000) do y with { a: y.a + 1 }')).toEqual(num(10005));
  });

  it('charges a step for every field it copies, and reuses a state given back as it is (#514 review)', () => {
    const fields = Array.from({ length: 64 }, (_, i) => `f${i}: ${i}`).join(', ');
    const limits = { ...DEFAULT_LIMITS, maxSteps: 5000 };
    const run = (step: string) => {
      const p = parse([{ id: 'b', text: `input k = 1 in 1..2000\nys = scan y = { ${fields} } for i in range(1, k) do ${step}\nn = ys[len(ys) - 1].f0` }], limits);
      expect(p.diagnostics).toEqual([]);
      const s = createSession(p, limits);
      s.set('k', 1000);
      return s.get('n');
    };
    // 1,000 copies of 64 fields are over 5,000 steps.
    expect(run('y with { f0: y.f0 + 1 }')).toMatchObject({ kind: 'error', message: expect.stringContaining('too many steps (limit 5000)') });
    // A step that gives the state back copies nothing.
    expect(run('y')).toEqual(num(0));
  });

  it('counts copied fields in the static cost too, so a folded constant fits the same budget (#514 review)', () => {
    const text = 'v = (fold y = { a: 0, b: 5 } for i in [1, 2, 3] do { a: y.a + 1, b: y.b }).a';
    const at = (maxSteps: number) => { const limits = { ...DEFAULT_LIMITS, maxSteps }; return createSession(parse([{ id: 'b', text }], limits), limits).get('v'); };
    expect(at(40)).toMatchObject({ kind: 'error', message: expect.stringContaining('too many steps') });
    expect(at(45)).toEqual(num(3));
  });

  it('evaluates every field at every step: an error in one is the loop\'s error', () => {
    const p = program('f = fold y = { a: 1, b: 2 } for i in range(1, 3) do { a: y.a + 1, b: 1 / (i - 2) }\nys = scan y = { a: 1, b: 2 } for i in range(1, 3) do { a: y.a + 1, b: 1 / (i - 2) }');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(s.get('f.a')).toMatchObject({ kind: 'error', message: 'the state of fold, field b: division by zero' });
    expect(s.get('ys')).toMatchObject({ kind: 'error', message: 'the state of scan, field b: division by zero' });
    // A nested field's error names its whole path.
    const nested = program('f = fold y = { a: 1, b: { c: 2 } } for i in range(1, 3) do { a: y.a + 1, b: { c: 1 / (i - 2) } }');
    expect(nested.diagnostics).toEqual([]);
    expect(createSession(nested).get('f.a')).toMatchObject({ kind: 'error', message: 'the state of fold, field b.c: division by zero' });
  });
});

describe('record state: types', () => {
  it('needs the same fields at every step', () => {
    expect(onlyError('xs = scan y = { a: 1 } for i in [1, 2] do { b: 2 }')).toEqual({
      message: 'each step of scan gives the next state, a record of the initial value\'s type: { a } and this step\'s { b }; only one has "a"', line: 1, column: 43,
    });
    // The same fields with another nested type don't list the fields twice.
    expect(onlyError('f = fold y = { a: { b: 1 } } for i in [1] do { a: 2 }').message)
      .toBe('each step of fold gives the next state, a record of the initial value\'s type; "a" is a record in one and a number in the other');
    expect(onlyError('xs = fold y = { a: 1 } for i in [1, 2] do 3').message).toBe('each step of fold gives the next state, a record { a } like the initial value; this is a number');
    expect(onlyError('xs = scan y = 0 for i in [1, 2] do { a: 3 }').message).toBe('each step of scan gives the next state, a number like the initial value; this is a record { a }');
    expect(onlyError('xs = scan y = { a: 1 } for i in [1, 2] do [1]').message).toBe('each step of scan gives the next state, a record { a }; this is an array');
  });

  it('stays open when the initial value is (an element of [])', () => {
    expect(v('sum(for r in [] do (fold y = r for i in [1] do { a: 1 }).a)')).toEqual(num(0));
    // The source is still checked.
    expect(onlyError('t = sum(for r in [] do (fold y = r for i in 5 do { a: 1 }).a)').message).toMatch(/fold needs an array after "in"/);
  });

  it('may be an array since milestone 4c, of one type at every step', () => {
    expect(errors(program('xs = fold y = [1] for i in [1] do y'))).toEqual([]);
    expect(onlyError('xs = fold y = [1] for i in [1] do { a: 1 }')).toEqual({ message: 'each step of fold gives the next state, an array of numbers like the initial value; this is a record { a }', line: 1, column: 35 });
  });

  it('takes an array of records as the source too (milestone 4a; more in loop-record-sources.test.ts)', () => {
    expect(v('f.s', 'rows = [{ a: 1 }, { a: 2 }]\nf = fold y = { s: 0 } for r in rows do { s: y.s + r.a }')).toEqual(num(3));
  });
});

describe('record state in functions', () => {
  it('infers the state from the initial value, also from a parameter', () => {
    expect(v('grow({ b: 100, n: 0 }, 3, 10)[2].n', 'fn grow(s0, n, r) scan y = s0 for i in range(1, n) do { b: y.b * (1 + r / 100), n: y.n + 1 }')).toEqual(num(3));
    expect(v('last({ n: 0, k: 7 }, 4).n', 'fn last(s0, n) fold y = s0 for i in range(1, n) do y with { n: y.n + i }')).toEqual(num(10));
    expect(v('total(4)', 'fn total(n) fold t = 0 for i in range(1, n) do t + i')).toEqual(num(10));
  });

  it('checks the step against the state', () => {
    expect(onlyError('fn bad() fold y = { a: 1 } for i in [1] do 2\nt = 1').message)
      .toBe('each step of fold gives the next state, a record { a } like the initial value; this step is a number, but a record { a } is needed');
    expect(onlyError('fn bad() scan y = { a: 1 } for i in [1] do [1]\nt = 1').message)
      .toBe('each step of scan gives the next state, a record { a } like the initial value; this is an array');
    expect(onlyError('fn bad(s) scan y = s for i in [1] do { a: 1 }\nt = bad({ b: 1 })').message).toBe('argument 1 of bad has no field "a"');
  });

  it('counts a state type with shared subtypes once per subtype (#514 review)', () => {
    // d doubles the type at each level: expanded, 40 levels would be 2^40 fields to walk.
    let t = '{ x: 1 }';
    for (let i = 0; i < 40; i++) t = `d(${t})`;
    const started = performance.now();
    const p = program(`fn d(r) { a: r, b: r }\nfn f(n) fold y = ${t} for i in range(1, n) do y\nv = 1`);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(p.diagnostics).toEqual([]);
  });

  it('takes an array state through a call (milestone 4c)', () => {
    expect(v('len(f([1, 2]))', 'fn f(xs) fold y = xs for i in [1] do y')).toEqual(num(2));
  });
});

// Acceptance (milestone 2): 530A's yearly records from its own `nextYear` step and one scan, against
// the chain of 39 names it replaces. Both fixtures are the page's calc block; only the chain differs.
describe('530A: one scan instead of 39 names', () => {
  const fixture = (name: string) => readFileSync(new URL(`./fixtures/account-530a-${name}.calc`, import.meta.url), 'utf8');
  const chain = program(fixture('chain'));
  const scan = program(fixture('scan'));
  const fields = ['age', 'w', 'd', 'j', 'ded', 'b', 'a', 'c', 'u', 't', 'total', 'done'];

  it('has no diagnostics', () => {
    expect(chain.diagnostics).toEqual([]);
    expect(scan.diagnostics).toEqual([]);
  });

  it('gives ages 19–57 and every field of every year exactly as before', { timeout: 30_000 }, () => {
    const cases: Record<string, number>[] = [{}, { growth: -20, start: 18, balance: 1000000, basis: 0, salary: 0 }, { mode: 0, start: 24 }, { mode: 1, term: 40 }];
    let state = 482;
    const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; };
    for (let i = 0; i < 40; i++) {
      const values = Object.fromEntries(chain.inputs.map(input => {
        const { min = 0, max = 1 } = input.range ?? {};
        return [input.name, Math.round(min + random() * (max - min))];
      }));
      values.child_cap = [0, 10, 12, 22, 24, 32, 35, 37][i % 8]!;
      values.parent_cap = [0, 10, 12, 22, 24, 32, 35, 37][(i + 3) % 8]!;
      cases.push(values);
    }
    let early = 0;
    for (const values of cases) {
      const a = createSession(chain), b = createSession(scan);
      for (const [k, x] of Object.entries(values)) { a.set(k, x); b.set(k, x); }
      const path = b.get('path') as { kind: string; element: string; items: Record<string, number>[] };
      expect(path.element).toBe('record');
      expect(path.items.map(y => y.age)).toEqual(Array.from({ length: 39 }, (_, i) => 19 + i));
      path.items.forEach((year, i) => {
        for (const f of fields) expect(year[f], `y${19 + i}.${f} ${JSON.stringify(values)}`).toBe((a.get(`y${19 + i}.${f}`) as { value: number }).value);
      });
      for (const name of ['remaining', 'y57.total', 'y57.done']) expect(b.get(name), name).toEqual(a.get(name));
      // Scenarios where the page's table would stop early still compute all 39 years.
      if ((a.get('y57.done') as { value: number }).value > 0) early++;
    }
    expect(early).toBeGreaterThan(0);
  });
});

// Acceptance (milestone 3, #517): the page's table from the scan (rows=path after from=y18) shows the
// same rows, cells and end as the table that steps with next=nextYear(row), in every kind of scenario.
describe('530A: the table from the scan', () => {
  const fixture = (name: string) => readFileSync(new URL(`./fixtures/account-530a-${name}.calc`, import.meta.url), 'utf8');
  const chain = program(fixture('chain'));
  const scan = program(fixture('scan'));
  const until = 'row.done > 0 or row.b < 0.005';
  const cells = ['row.age', 'row.w', 'row.d', 'row.j > 0', 'row.ded', 'row.b', 'row.c', 'row.u', 'row.t'];

  it('cuts on the prefix, later, or at the limit exactly as next= does', { timeout: 30_000 }, () => {
    const cases: Record<string, number>[] = [{}, { balance: 0, annual: 0 }, { mode: 1, term: 40, growth: 25, balance: 1000000 }, { start: 57, growth: 25, annual: 5000 }];
    let state = 517;
    const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; };
    for (let i = 0; i < 40; i++) {
      cases.push(Object.fromEntries(chain.inputs.map(input => {
        const { min = 0, max = 1 } = input.range ?? {};
        return [input.name, Math.round(min + random() * (max - min))];
      })));
    }
    const kinds = { prefix: 0, later: 0, limit: 0 };
    for (const values of cases) {
      const a = createSession(chain), b = createSession(scan);
      for (const [k, x] of Object.entries(values)) { a.set(k, x); b.set(k, x); }
      const viaNext = a.compileRows({ from: 'y18', next: 'nextYear(row)', until, cells }).evaluate(40);
      const viaRows = b.compileRows({ from: 'y18', rows: 'path', until, cells });
      expect(viaRows.problems).toEqual([]);
      expect(viaRows.evaluate(40), JSON.stringify(values)).toEqual(viaNext);
      if (viaNext.end.kind === 'max') kinds.limit++;
      else if (viaNext.count === 1) kinds.prefix++;
      else kinds.later++;
    }
    expect(kinds.prefix).toBeGreaterThan(0);
    expect(kinds.later).toBeGreaterThan(0);
    expect(kinds.limit).toBeGreaterThan(0);
  });
});
