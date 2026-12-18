/*
 * Records holding arrays (docs/CALC-NESTED.md milestone 4b): literals, reading, `with`, functions,
 * arrays of such records, fold/scan state, document fields as array names, `==`, host results,
 * limits and positioned errors. Arrays of arrays inside them: nested-arrays.test.ts (milestone 4c).
 */
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, parse, type Program } from '../src/index.js';

const program = (text: string, limits = DEFAULT_LIMITS) => parse([{ id: 'b', text }], limits);
const num = (value: number) => ({ kind: 'value', value });
const errors = (p: Program) => p.diagnostics.filter(d => d.severity === 'error');
/** `v = <text>` after `prelude`, expecting no diagnostics (or exactly the messages given). */
function v(text: string, prelude = '', messages: readonly string[] = []): unknown {
  const p = program(`${prelude}${prelude ? '\n' : ''}v = ${text}`);
  expect(p.diagnostics.map(d => d.message), text).toEqual(messages);
  return createSession(p).get('v');
}
/** The errors of `text`, with their positions. */
function errorsAt(text: string) {
  return errors(program(text)).map(d => ({ message: d.message, line: d.span.line, column: d.span.column }));
}

const B = 'b = { rates: [10, 12, 22], starts: [0, 100, 200, 1e20], n: 3 }';

describe('records holding arrays: making and reading them', () => {
  it('reads an array field by index, with len, for, sum and in', () => {
    expect(v('b.rates[1]', B)).toEqual(num(12));
    expect(v('len(b.starts)', B)).toEqual(num(4));
    expect(v('sum(for r in b.rates do r * 2)', B)).toEqual(num(88));
    expect(v('sum(b.rates) + max(b.rates) + mean(b.rates)', B)).toEqual(num(44 + 22 + 44 / 3));
    expect(v('22 in b.rates', B)).toEqual(num(1));
    expect(v('{ rates: [1, 2], n: 0 }.rates[1]')).toEqual(num(2));
  });

  it('holds arrays of records, nested records with arrays, document arrays and computed arrays', () => {
    expect(v('b.rows[1].a + sum(for r in b.rows do r.a)', 'b = { rows: [{ a: 1 }, { a: 2 }] }')).toEqual(num(5));
    expect(v('b.m.ys[1]', 'b = { m: { ys: [4, 5] } }')).toEqual(num(5));
    expect(v('b.r[2]', 'rs = [1, 2, 3]\nb = { r: rs }')).toEqual(num(3));
    expect(v('len(b.xs)', 'input k = 3 in 1..9\nb = { xs: range(1, k) }')).toEqual(num(3));
  });

  it('keeps [] as a field, open until a branch or a step gives it a type', () => {
    expect(v('len(b.xs)', 'b = { xs: [] }')).toEqual(num(0));
    expect(program('b = { xs: [] }').diagnostics).toEqual([]); // no "always an empty array" warning for a field
    expect(v('b.xs[0].a', 'input c = 0 in 0..1\nb = if c then { xs: [] } else { xs: [{ a: 7 }] }', ['b.xs[0] can be outside b.xs: the index is 0, and b.xs has 0 to 1 elements'])).toEqual(num(7));
    const p = program('input c = 0 in 0..1\nb = if c then { xs: [] } else { xs: [{ a: 7 }] }');
    const s = createSession(p);
    s.set('c', 1);
    expect(s.get('b.xs')).toEqual({ kind: 'array', element: 'record', items: [] });
  });

  it('gives a [] field the type of a later element, an array branch, a with or a nested branch (#527 review)', () => {
    const cases = [
      'rs = [{ xs: [] }, { xs: [{ a: 7 }] }]\nr = rs[1].xs[0]',
      'a = { xs: [] }\nc = a with { xs: [{ a: 7 }] }\nr = c.xs[0]',
      'input c = 0 in 0..1\nq = if c then { ys: [{ xs: [] }] } else { ys: [{ xs: [{ a: 7 }] }] }\nr = q.ys[0].xs[0]',
      'input c = 0 in 0..1\nrs = if c then [{ xs: [] }] else [{ xs: [{ a: 7 }] }]\nr = rs[0].xs[0]',
    ];
    for (const text of cases) {
      const p = program(`${text}\nv = r.a`);
      expect(p.diagnostics, text).toEqual([]);
      const s = createSession(p);
      expect(s.get('r'), text).toEqual({ kind: 'record', fields: ['a'] });
      expect(s.get('v'), text).toEqual(num(7));
    }
    // A later element is checked against the type the earlier ones gave.
    expect(errorsAt('rs = [{ xs: [] }, { xs: [1] }, { xs: [{ a: 7 }] }]')).toEqual([{ message: 'every element of an array has the same type: element 1 is a record { xs }, element 3 is a record { xs }; "xs" is an array of numbers in one and an array of records { a } in the other', line: 1, column: 32 }]);
    expect(errorsAt('input c = 0 in 0..1\nrs = if c then [{ xs: [] }] else if c > 0 then [{ xs: [1] }] else [{ xs: [{ a: 7 }] }]')).toHaveLength(1);
  });

  it('works in blocks, with destructuring, and in bindings', () => {
    expect(v('{ r = { xs: [1, 2] }; r.xs[1] }')).toEqual(num(2));
    expect(v('rates[1] + starts[1]', `${B}\n{ rates, starts } = b`)).toEqual(num(112));
    const s = createSession(program(B));
    expect(s.compile('b.rates[2] + len(b.starts)').evaluate()).toEqual(num(26));
  });

  it('chooses between records with arrays with if', () => {
    const p = program('s1 = { st: [0, 10] }\ns2 = { st: [0, 20] }\ninput f = 0 in 0..1\nb = if f then s2 else s1\nx = b.st[1]');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(s.get('x')).toEqual(num(10));
    s.set('f', 1);
    expect([s.get('x'), s.get('b.st')]).toEqual([num(20), { kind: 'array', items: [0, 20] }]);
  });
});

describe('records holding arrays: document fields and hosts', () => {
  it('makes each array field a document array name, and lists it among the record\'s fields', () => {
    const s = createSession(program(`${B}\nm = { x: { ys: [{ a: 1 }] } }`));
    expect(s.get('b')).toEqual({ kind: 'record', fields: ['rates', 'starts', 'n'] });
    expect(s.get('b.rates')).toEqual({ kind: 'array', items: [10, 12, 22] });
    expect(s.get('b.n')).toEqual(num(3));
    expect(s.get('m.x')).toEqual({ kind: 'record', fields: ['ys'] });
    expect(s.get('m.x.ys')).toEqual({ kind: 'array', element: 'record', items: [{ a: 1 }] });
  });

  it('recomputes an array field when an input changes', () => {
    const s = createSession(program('input k = 1 in 1..9\nb = { xs: range(1, k), n: k }\nx = len(b.xs)'));
    expect(s.get('x')).toEqual(num(1));
    s.set('k', 4);
    expect([s.get('x'), s.get('b.xs')]).toEqual([num(4), { kind: 'array', items: [1, 2, 3, 4] }]);
  });

  it('shows arrays inside the records of an array, every element counted', () => {
    const s = createSession(program('rs = [{ xs: [1], k: 1 }, { xs: [2, 3], k: 2 }]'));
    expect(s.get('rs')).toEqual({ kind: 'array', element: 'record', items: [{ xs: [1], k: 1 }, { xs: [2, 3], k: 2 }] });
    const item = (s.get('rs') as unknown as { items: { xs: number[] }[] }).items[1]!;
    expect(Object.isFrozen(item.xs)).toBe(true);
    // 2,000 records of a 60-element array: past MAX_HOST_ITEMS (100,000 nodes).
    const big = createSession(program('rs = for i in range(1, 2000) do { xs: range(1, 60) }'));
    expect(big.get('rs')).toMatchObject({ kind: 'error', message: expect.stringContaining('too large to show') });
  });

  it('names the place of an error inside an array field', () => {
    const s = createSession(program('input d = 0 in 0..1\nrs = [{ xs: for i in [1] do 1 / d }]'));
    expect(s.get('rs')).toMatchObject({ kind: 'error', message: 'rs[0].xs: division by zero' });
  });

  it('runs generated rows over records holding arrays', () => {
    const s = createSession(program('ys = [{ xs: [1, 2], k: 1 }, { xs: [3], k: 2 }]'));
    const rows = s.compileRows({ rows: 'ys', cells: ['row.xs[0]', 'len(row.xs)'] });
    expect(rows.problems).toEqual([]);
    expect(rows.evaluate(10).cells).toEqual([[num(1), num(2)], [num(3), num(1)]]);
  });
});

describe('records holding arrays: with, functions and arrays of them', () => {
  it('replaces and adds array fields with with and with new', () => {
    expect(v('c.xs[0] + d.xs[1] + d.n', 'a = { xs: [1, 2] }\nc = a with { xs: [3] }\nd = a with new { n: 10 }')).toEqual(num(15));
    expect(v('c.xs[0]', 'a = { xs: [] }\nc = a with { xs: [4] }')).toEqual(num(4));
  });

  it('passes them to functions and returns them, with inferred array fields', () => {
    expect(v('f({ xs: [5] }) + f({ xs: [6], other: 1 })', 'fn f(r) r.xs[0]')).toEqual(num(11));
    expect(v('len(g(4).xs) + h.xs[2]', 'fn g(n) { xs: range(1, n), n: n }\nh = g(3)')).toEqual(num(7));
    expect(v('first({ rows: [{ a: 9 }] })', 'fn first(b) b.rows[0].a')).toEqual(num(9));
    const p = program('fn g(n) { xs: range(1, n), n: n }\nh = g(3)');
    expect(createSession(p).get('h.xs')).toEqual({ kind: 'array', items: [1, 2, 3] });
  });

  it('indexes an array of records holding arrays, and loops over it', () => {
    const text = 'single = { rates: [10, 12], starts: [0, 100, 1e20] }\njoint = { rates: [10, 12], starts: [0, 200, 1e20] }\nstatuses = [single, joint]\ninput f = 1 in 0..1';
    expect(v('statuses[f].starts[1]', text)).toEqual(num(200));
    expect(v('sum(for s in statuses do s.starts[1])', text)).toEqual(num(300));
    expect(createSession(program(text)).get('statuses')).toEqual({ kind: 'array', element: 'record', items: [{ rates: [10, 12], starts: [0, 100, 1e20] }, { rates: [10, 12], starts: [0, 200, 1e20] }] });
  });

  it('carries array fields in fold and scan state', () => {
    expect(v('y.n + y.xs[1]', 'y = fold s = { xs: [0], n: 0 } for i in range(1, 3) do { xs: [i, i * 10], n: s.n + len(s.xs) }')).toEqual(num(35));
    const p = program('z = scan s = { xs: [0] } for i in range(1, 2) do { xs: range(1, i) }');
    expect(createSession(p).get('z')).toEqual({ kind: 'array', element: 'record', items: [{ xs: [1] }, { xs: [1, 2] }] });
    // A [] field of the initial value takes the step's type.
    expect(v('y.xs[0].a', 'y = fold s = { xs: [] } for i in [1, 2] do { xs: [{ a: i }] }')).toEqual(num(2));
  });

  it('shares an array field when it copies a state: one step, not one per element', () => {
    // 1,000 copies of a 5,000-element array would be 5 million steps; shared, it fits 50,000.
    const limits = { ...DEFAULT_LIMITS, maxSteps: 50_000 };
    const p = program('input k = 1000 in 1..1000\ny = fold s = { xs: range(1, 5000), n: 0 } for i in range(1, k) do s with { n: s.n + 1 }\nv = y.n + len(y.xs)', limits);
    expect(p.diagnostics).toEqual([]);
    expect(createSession(p, limits).get('v')).toEqual(num(6000));
  });

  it('counts an array field as one leaf of MAX_LEAVES', () => {
    expect(v('len(b.xs)', 'b = { xs: range(1, 5000) }')).toEqual(num(5000));
  });
});

describe('records holding arrays: ==, != and in', () => {
  it('compares array fields by length, then element by element', () => {
    expect(v('a == { xs: [1, 2] }', 'a = { xs: [1, 2] }')).toEqual(num(1));
    expect(v('a == { xs: [1] }', 'a = { xs: [1, 2] }')).toEqual(num(0));
    expect(v('a != { xs: [1, 3] }', 'a = { xs: [1, 2] }')).toEqual(num(1));
    expect(v('{ xs: [1, 2] } in [a, { xs: [3] }]', 'a = { xs: [1, 2] }')).toEqual(num(1));
    expect(v('{ rows: [{ a: 1 }] } == { rows: [{ a: 1 }] }')).toEqual(num(1));
    expect(v('f({ xs: [1] }, { xs: [1] })', 'fn f(p, q) p == q')).toEqual(num(1));
  });

  it('reads every element of equal-length arrays: an error in one is the result', () => {
    const s = createSession(program('input d = 0 in 0..1\nq = { xs: [1, 1 / d] } == { xs: [2, 2] }'));
    expect(s.get('q')).toMatchObject({ kind: 'error', message: 'division by zero' });
    s.set('d', 1);
    expect(s.get('q')).toEqual(num(0));
  });

  it('refuses records whose array fields have different types, at the operator', () => {
    expect(errorsAt('a = { xs: [1, 2] }\nq = a == { xs: [{ v: 1 }] }')).toEqual([{ message: 'records of different types can\'t be compared; "xs" is an array of numbers in one and an array of records { v } in the other', line: 2, column: 5 }]);
    expect(errorsAt('a = { xs: [1, 2] }\nq = a == { xs: 1 }')).toEqual([{ message: 'records of different types can\'t be compared; "xs" is an array in one and a number in the other', line: 2, column: 5 }]);
  });
});

describe('records holding arrays: errors, positioned', () => {
  it('says how to use an array field where a number, a record or an index is needed', () => {
    expect(errorsAt(`${B}\nv = b.rates + 1`)).toEqual([{ message: '"b.rates" is an array; use sum(b.rates), len(b.rates), mean(b.rates), min(b.rates) or max(b.rates) to get a number from it', line: 2, column: 5 }]);
    expect(errorsAt(`${B}\nv = b.rates.q`)).toEqual([{ message: '"b.rates" is an array, not a record, so it has no field "q"', line: 2, column: 5 }]);
    expect(errorsAt(`${B}\nv = b.n[0]`)).toEqual([{ message: '"b.n" is a number, not an array, so it can\'t be indexed', line: 2, column: 5 }]);
    expect(errorsAt(`${B}\nv = sum(b)`)).toEqual([{ message: 'sum needs an array, such as [1, 2, 3], range(1, 10) or for x in … do …; this is a record', line: 2, column: 9 }]);
  });

  it('keeps a field\'s type in with and if', () => {
    expect(errorsAt('a = { xs: [1, 2] }\nc = a with { xs: 3 }')).toEqual([{ message: 'with can\'t change the type of "xs": it is an array of numbers, and the new value is a number', line: 2, column: 14 }]);
    expect(errorsAt('a = { xs: [1, 2] }\nc = a with { xs: [{ a: 1 }] }')).toEqual([{ message: 'with can\'t change the type of "xs": it is an array of numbers, and the new value is an array of records { a }', line: 2, column: 14 }]);
    expect(errorsAt('a = { xs: [1, 2] }\nc = if 1 then a else { xs: 3 }')).toEqual([{ message: 'the branches of if give records of different types; "xs" is an array in one and a number in the other', line: 2, column: 22 }]);
    expect(errorsAt('y = fold s = { xs: [1] } for i in [1] do { xs: 2 }')).toEqual([{ message: 'each step of fold gives the next state, a record of the initial value\'s type; "xs" is an array in one and a number in the other', line: 1, column: 42 }]);
  });

  it('checks array fields through function arguments', () => {
    expect(errorsAt('fn f(r) r.xs[0]\nv = f({ xs: 1 })')).toEqual([{ message: 'argument 1 of f has a field "xs" that is a number, but an array is needed', line: 2, column: 7 }]);
    expect(errorsAt('fn f(r) sum(r.xs)\nv = f({ xs: [{ a: 1 }] })')).toHaveLength(1);
  });

  it('lets a record hold arrays of arrays (milestone 4c; more in nested-arrays.test.ts)', () => {
    expect(errorsAt('r = { a: [[1], [2]] }\nv = r.a[1][0]')).toEqual([]);
    expect(errorsAt('fn g(x) { a: [[x]] }')).toEqual([]);
    expect(errorsAt('r = { a: [[1], [2]] }\nv = sum(r.a)')).toEqual([{ message: 'sum needs an array of numbers; "r.a" is an array of arrays of numbers: reduce each element first, such as sum(for row in r.a do sum(row))', line: 2, column: 9 }]);
  });
});

/*
 * Acceptance (milestone 4b): 2026 federal income tax by filing status. The current way, as in the
 * 530A page, picks a status's thresholds with an if chain and builds bracket records from them;
 * the new way keeps each status as one record holding its rates and starts, chosen by index from
 * an array of four records, and folds over the brackets. Both give the same tax, for every status
 * and many incomes, and match plain JavaScript.
 */
describe('tax brackets: four statuses as records holding arrays', () => {
  const RATES = [10, 12, 22, 24, 32, 35, 37];
  const STARTS = [
    [0, 12400, 50400, 105700, 201775, 256225, 640600], // single
    [0, 24800, 100800, 211400, 403550, 512450, 768700], // married filing jointly
    [0, 17700, 67450, 105700, 201750, 256200, 640600], // head of household
    [0, 12400, 50400, 105700, 201775, 256225, 384350], // married filing separately
  ];
  const list = (xs: number[]) => `[${xs.join(', ')}]`;
  const text = `input filing = 0 in 0..3
input income = 50000 in 0..5000000
// The current way: thresholds by an if chain, then one record per bracket.
rates = ${list(RATES)}
thresholds = if filing == 1 then ${list(STARTS[1]!.slice(1))}
  else if filing == 2 then ${list(STARTS[2]!.slice(1))}
  else if filing == 3 then ${list(STARTS[3]!.slice(1))}
  else ${list(STARTS[0]!.slice(1))}
fn brackets(t) for i in range(0, 6) do { lo: if i == 0 then 0 else t[i - 1], hi: if i == 6 then 1e20 else t[i], rate: rates[i] }
fn old_tax(x, br) sum(for b in br do max(0, min(x, b.hi) - b.lo) * b.rate / 100)
owed_old = old_tax(income, brackets(thresholds))
// The new way: each status is a record holding its rates and starts (1e20 closes the top bracket).
single = { rates: ${list(RATES)}, starts: ${list([...STARTS[0]!, 1e20])} }
joint = { rates: ${list(RATES)}, starts: ${list([...STARTS[1]!, 1e20])} }
head = { rates: ${list(RATES)}, starts: ${list([...STARTS[2]!, 1e20])} }
separate = { rates: ${list(RATES)}, starts: ${list([...STARTS[3]!, 1e20])} }
statuses = [single, joint, head, separate]
chosen = statuses[filing]
fn tax(x, b) fold t = 0 for i in range(0, len(b.rates) - 1) do
  t + max(0, min(x, b.starts[i + 1]) - b.starts[i]) * b.rates[i] / 100
owed = tax(income, chosen)
top = chosen.starts[len(chosen.starts) - 2]`;
  const p = program(text);

  it('has no diagnostics', () => {
    expect(p.diagnostics).toEqual([]);
  });

  it('gives the same tax as the per-status arrays for every status and many incomes', { timeout: 30_000 }, () => {
    const s = createSession(p);
    const value = (name: string) => {
      const r = s.get(name);
      if (r?.kind !== 'value') throw new Error(`${name}: ${JSON.stringify(r)}`);
      return r.value;
    };
    let seed = 492;
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
    const incomes = [0, 1, 5_000_000, ...STARTS.flat().flatMap(t => [t - 1, t, t + 1]).filter(x => x >= 0)];
    for (let i = 0; i < 60; i++) incomes.push(Math.round(random() * 1_200_000));
    for (let filing = 0; filing < 4; filing++) {
      s.set('filing', filing);
      expect(value('top')).toBe(STARTS[filing]![6]);
      for (const income of incomes) {
        s.set('income', income);
        const expected = RATES.reduce((t, r, i) => t + Math.max(0, Math.min(income, STARTS[filing]![i + 1] ?? 1e20) - STARTS[filing]![i]!) * r / 100, 0);
        expect(value('owed'), `filing ${filing}, income ${income}`).toBe(value('owed_old'));
        expect(value('owed')).toBeCloseTo(expected, 6);
      }
    }
  });

  it('shows the statuses to hosts with their arrays', () => {
    const s = createSession(p);
    expect(s.get('chosen')).toEqual({ kind: 'record', fields: ['rates', 'starts'] });
    s.set('filing', 1);
    expect(s.get('chosen.starts')).toEqual({ kind: 'array', items: [...STARTS[1]!, 1e20] });
    expect((s.get('statuses') as unknown as { items: unknown[] }).items).toHaveLength(4);
  });
});
