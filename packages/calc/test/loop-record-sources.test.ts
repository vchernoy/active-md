/*
 * fold and scan over arrays of records (docs/CALC-NESTED.md milestone 4a): the element is a run-time
 * record with lazy fields, as in `for`; the state is a number or a record, also one of the source's
 * element type, so a single fold finds the best element and its key (#483).
 */
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, parse, type Program } from '../src/index.js';

const program = (text: string, limits = DEFAULT_LIMITS) => parse([{ id: 'b', text }], limits);
const num = (value: number) => ({ kind: 'value', value });
const errors = (p: Program) => p.diagnostics.filter(d => d.severity === 'error');
/** `v = <text>` after `prelude`, expecting no diagnostics. */
function v(text: string, prelude = ''): unknown {
  const p = program(`${prelude}${prelude ? '\n' : ''}v = ${text}`);
  expect(p.diagnostics, text).toEqual([]);
  return createSession(p).get('v');
}
/** The errors of `text`, with their positions. */
function errorsAt(text: string) {
  return errors(program(text)).map(d => ({ message: d.message, line: d.span.line, column: d.span.column }));
}

const WS = 'ws = [{ v: 1, k: 10 }, { v: 3, k: 20 }, { v: 2, k: 30 }]';

describe('record sources: fold and scan in the document', () => {
  it('folds to a number', () => {
    expect(v('fold t = 0 for w in ws do t + w.v', WS)).toEqual(num(6));
    expect(v('fold t = 0 for w in ws do max(t, w.k)', WS)).toEqual(num(30));
  });

  it('scans to an array of numbers', () => {
    const p = program(`${WS}\nc = scan t = 0 for w in ws do t + w.v`);
    expect(p.diagnostics).toEqual([]);
    expect(createSession(p).get('c')).toEqual({ kind: 'array', items: [1, 4, 6] });
  });

  it('folds to the best element, a record of the source\'s type, and reads its key', () => {
    const p = program(`${WS}\nbest = fold b = ws[0] for w in ws do if w.v > b.v then w else b\nbest_k = best.k`);
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(s.get('best')).toEqual({ kind: 'record', fields: ['v', 'k'] });
    expect([s.get('best.v'), s.get('best_k')]).toEqual([num(3), num(20)]);
    // Ties keep the first, as `>` leaves the state alone.
    expect(v('(fold b = ws[0] for w in ws do if w.v > b.v then w else b).k', 'ws = [{ v: 2, k: 1 }, { v: 2, k: 2 }]')).toEqual(num(1));
  });

  it('scans to an array of records: the running best, for hosts too', () => {
    const p = program(`${WS}\nrun = scan b = ws[0] for w in ws do if w.v > b.v then w else b`);
    expect(p.diagnostics).toEqual([]);
    expect(createSession(p).get('run')).toEqual({ kind: 'array', element: 'record', items: [{ v: 1, k: 10 }, { v: 3, k: 20 }, { v: 3, k: 20 }] });
    expect(v('run[2].k + len(run)', `${WS}\nrun = scan b = ws[0] for w in ws do if w.v > b.v then w else b`)).toEqual(num(23));
  });

  it('makes new records from the elements, with with and nested fields', () => {
    expect(v('(fold s = { n: 0, top: 0 } for w in ws do { n: s.n + 1, top: max(s.top, w.k) }).top', WS)).toEqual(num(30));
    expect(v('(scan s = ws[0] for w in ws do w with { k: s.k + w.k })[2].k', WS)).toEqual(num(70));
    expect(v('(fold b = xs[0] for x in xs do if x.p.q > b.p.q then x else b).p.q', 'xs = [{ p: { q: 1 } }, { p: { q: 5 } }]')).toEqual(num(5));
  });

  it('runs over a for of records, in a block, and over [] (the initial value)', () => {
    expect(v('(fold b = rs[0] for r in rs do if r.sq > b.sq then r else b).i', 'rs = for i in range(-3, 2) do { i: i, sq: i * i }')).toEqual(num(-3));
    expect(v(`{ b = fold b = ws[0] for w in ws do if w.k > b.k then w else b; b.v }`, WS)).toEqual(num(2));
    expect(v('fold t = 7 for w in [] do t + w.v')).toEqual(num(7));
    expect(v('(fold b = { v: 4 } for w in [] do w).v')).toEqual(num(4));
  });

  it('reads an element\'s fields only when the body reads them', () => {
    const lazy = 'input z = 0 in 0..1\nws = [{ v: 1, e: 1 / z }, { v: 2, e: 1 }]';
    expect(v('fold t = 0 for w in ws do t + w.v', lazy)).toEqual(num(3));
    // Kept as the state: still never chosen, so its field is never needed.
    expect(v('(fold b = ws[1] for w in ws do if w.v > b.v then w else b).v', lazy)).toEqual(num(2));
  });
});

describe('record sources: errors at run time and limits', () => {
  it('evaluates every field of an element that becomes the state, as for any record state', () => {
    const p = program('input z = 0 in 0..1\nws = [{ v: 1, e: 1 / z }, { v: 2, e: 1 }]\nf = fold b = ws[1] for w in ws do if w.v < b.v then w else b');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(s.get('f.v')).toEqual({ kind: 'error', message: 'the state of fold, field e: division by zero', span: expect.objectContaining({ line: 2, column: 18 }) });
    s.set('z', 1);
    expect(s.get('f.v')).toEqual(num(1));
  });

  it('gives a field\'s error where the body reads it, positioned', () => {
    const p = program('input z = 0 in 0..1\nws = [{ v: 1 / z }]\nc = scan t = 0 for w in ws do t + w.v');
    expect(p.diagnostics).toEqual([]);
    expect(createSession(p).get('c')).toEqual({ kind: 'error', message: 'division by zero', span: expect.objectContaining({ line: 2, column: 12 }) });
  });

  it('runs 10,000 records without growing the stack, and stops at the step limit', () => {
    const big = 'input k = 0 in 0..10\nws = for i in range(1, 10000) do { v: (i * 7919 + k) % 10007, i: i }\nbest = fold b = ws[0] for w in ws do if w.v > b.v then w else b';
    const s = createSession(program(big));
    expect(s.get('best.v')).toEqual(num(10006));
    expect(s.get('best.i')).toEqual(num(1040));
    const limits = { ...DEFAULT_LIMITS, maxSteps: 50_000 };
    expect(createSession(program(big, limits), limits).get('best.v')).toMatchObject({ kind: 'error', message: expect.stringContaining('too many steps (limit 50000)') });
  });

  it('computes a document fold once for all of its fields', () => {
    // Each field alone needs about 375 steps; both fit 450 only if they share one evaluation.
    const limits = { ...DEFAULT_LIMITS, maxSteps: 450 };
    const p = program('input k = 0 in 0..10\nws = for i in range(1, 20) do { v: (i * 7 + k) % 11, i: i }\nbest = fold b = ws[0] for w in ws do if w.v > b.v then w else b', limits);
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p, limits);
    s.set('k', 3);
    expect([s.get('best.v'), s.get('best.i')]).toEqual([num(10), num(1)]);
  });
});

describe('record sources: types', () => {
  it('checks the step against the state, at the step', () => {
    expect(errorsAt(`${WS}\nf = fold t = 0 for w in ws do w`)).toEqual([{ message: 'each step of fold gives the next state, a number like the initial value; this is a record { v, k }', line: 2, column: 31 }]);
    expect(errorsAt(`${WS}\nf = scan t = { a: 1 } for w in ws do w`)).toEqual([{ message: 'each step of scan gives the next state, a record of the initial value\'s type: { a } and this step\'s { v, k }; only one has "a"', line: 2, column: 38 }]);
    expect(errorsAt(`${WS}\nf = fold b = ws[0] for w in ws do { v: w.v }`)).toEqual([{ message: 'each step of fold gives the next state, a record of the initial value\'s type: { v, k } and this step\'s { v }; only one has "k"', line: 2, column: 35 }]);
    // An array state is allowed since milestone 4c; its steps keep its type.
    expect(errorsAt(`${WS}\nf = len(fold b = ws for w in ws do b)`)).toEqual([]);
    expect(errorsAt(`${WS}\nf = len(fold b = ws for w in ws do [1])`)).toEqual([{ message: 'each step of fold gives the next state, an array of records { v, k } like the initial value; this is an array of numbers', line: 2, column: 36 }]);
  });

  it('reads the element as a record, positioned', () => {
    expect(errorsAt(`${WS}\nf = fold t = 0 for w in ws do t + w`)).toEqual([{ message: '"w" is a record { v, k }; use a field, such as w.v', line: 2, column: 35 }]);
    expect(errorsAt(`${WS}\nf = fold t = 0 for w in ws do t + w.q`)).toEqual([{ message: '"w" has no field "q"; did you mean "v"? It has v, k', line: 2, column: 37 }]);
    expect(errorsAt(`${WS}\nf = scan t = 0 for w in ws do w[0]`)).toEqual([{ message: '"w" is a record, not an array; read it by field, such as .v', line: 2, column: 31 }]);
  });

  it('still needs an array after "in"', () => {
    expect(errorsAt('r = { a: 1 }\nf = fold t = 0 for w in r do t')).toEqual([{ message: 'fold needs an array after "in", such as [1, 2, 3] or range(1, 10); this is a record', line: 2, column: 25 }]);
  });
});

describe('record sources in functions', () => {
  const BEST = 'fn best(ws) fold b = ws[0] for w in ws do if w.v > b.v then w else b';

  it('infers the element type from the fields read, for any records that have them', () => {
    expect(v('best(ws).k', `${BEST}\n${WS}`)).toEqual(num(20));
    expect(v('best([{ v: 5, name: 1 }, { v: 9, name: 2 }]).name', BEST)).toEqual(num(2));
    expect(v('total([{ v: 2, w: 0 }, { v: 3, w: 0 }])', 'fn total(ws) fold t = 0 for w in ws do t + w.v')).toEqual(num(5));
    expect(v('ks(ws)[2]', `fn ks(ws) scan t = 0 for w in ws do t + w.k\n${WS}`)).toEqual(num(60));
    // The element still works as a number when the body uses it as one.
    expect(v('total([1, 2, 3])', 'fn total(xs) fold t = 0 for x in xs do t + x')).toEqual(num(6));
  });

  it('gives a scan of records through a function to hosts', () => {
    const p = program(`fn top(ws) scan b = ws[0] for w in ws do if w.v > b.v then w else b\n${WS}\nr = top(ws)`);
    expect(p.diagnostics).toEqual([]);
    expect(createSession(p).get('r')).toEqual({ kind: 'array', element: 'record', items: [{ v: 1, k: 10 }, { v: 3, k: 20 }, { v: 3, k: 20 }] });
  });

  it('checks arguments and steps, positioned', () => {
    expect(errorsAt(`${BEST}\nk = best([1, 2])`)).toEqual([{ message: 'argument 1 of best is an array of numbers, but an array of records with "v" is needed', line: 2, column: 10 }]);
    expect(errorsAt(`${BEST}\nk = best([{ w: 1 }]).w`)).toEqual([{ message: 'argument 1 of best is an array of records { w }, but an array of records with "v" is needed', line: 2, column: 10 }]);
    expect(errorsAt('fn total(ws) fold t = 0 for w in ws do t + w\nk = total([{ v: 1 }])')).toEqual([{ message: 'argument 1 of total is an array of records { v }, but an array of numbers is needed', line: 2, column: 11 }]);
    expect(errorsAt('fn bad(ws) fold t = 0 for w in ws do { a: w.v }\nk = 1')).toEqual([{ message: 'each step of fold gives the next state, a number like the initial value; this step is a record { a }, but a number is needed', line: 1, column: 38 }]);
  });
});

/*
 * Acceptance (milestone 4a, #483): the S&P 500 rolling windows of investing-for-beginners. The page
 * finds the best and worst window with max/min of a numeric array and then, in a second pass, the
 * first year with that value; one record fold now gives the window and its year together. The
 * series is a made-up total-return index, deterministic and self-contained, for 150 years.
 */
describe('S&P rolling windows: the best window and its year in one fold', () => {
  let seed = 483;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  const tri = [1];
  for (let i = 1; i < 150; i++) tri.push(Number((tri[i - 1]! * (0.62 + random() * 0.9)).toPrecision(6)));
  const text = `tri = [${tri.join(', ')}]
input n = 20 in 1..100
last_start = 2020 - n
starts = range(1871, last_start)
fn at(xs, y) xs[y - 1871]
fn rate(x) x ^ (1 / n) - 1
fn drip_x(s) at(tri, s + n) / at(tri, s)
// The page today: numbers, then a second pass for the year.
drip_rates = for s in starts do rate(drip_x(s))
drip_best = max(drip_rates)
drip_worst = min(drip_rates)
fn year_of(xs, v) min(for s in starts if at(xs, s) == v then s)
drip_best_year = year_of(drip_rates, drip_best)
drip_worst_year = year_of(drip_rates, drip_worst)
// One record per window, and one fold each.
windows = for s in starts do { start: s, drip: rate(drip_x(s)) }
best = fold b = windows[0] for w in windows do if w.drip > b.drip then w else b
worst = fold b = windows[0] for w in windows do if w.drip < b.drip then w else b
best_year = best.start`;
  const p = program(text);

  it('has no diagnostics', () => {
    expect(p.diagnostics).toEqual([]);
  });

  it('gives the same best and worst windows and years for every window length', { timeout: 30_000 }, () => {
    const s = createSession(p);
    const value = (name: string) => {
      const r = s.get(name);
      if (r?.kind !== 'value') throw new Error(`${name}: ${JSON.stringify(r)}`);
      return r.value;
    };
    const years = new Set<number>();
    for (let n = 1; n <= 100; n++) {
      s.set('n', n);
      expect(value('best.drip'), `n = ${n}`).toBe(value('drip_best'));
      expect(value('best_year'), `n = ${n}`).toBe(value('drip_best_year'));
      expect(value('worst.drip'), `n = ${n}`).toBe(value('drip_worst'));
      expect(value('worst.start'), `n = ${n}`).toBe(value('drip_worst_year'));
      // And against the same calculation outside calc.
      const rates = Array.from({ length: 150 - n }, (_, i) => (tri[i + n]! / tri[i]!) ** (1 / n) - 1);
      expect(value('best_year')).toBe(1871 + rates.indexOf(Math.max(...rates)));
      years.add(value('best_year'));
    }
    // The series is not monotone: the best window moves as the length changes.
    expect(years.size).toBeGreaterThan(3);
  });
});
