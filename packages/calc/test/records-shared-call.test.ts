/*
 * A record-valued call is evaluated once per document record, not once per field (#351). The
 * fields still fold and keep their own dependencies as before; a live field reads its field from
 * one shared call, which the evaluator runs once per pass.
 */
import { describe, expect, it } from 'vitest';
import { Budget } from '../src/budget.js';
import { evaluateDisplay } from '../src/evaluate-expression.js';
import { createSession, DEFAULT_LIMITS, evaluate, parse, type Program } from '../src/index.js';

const program = (text: string) => parse([{ id: 'b', text }]);
const num = (value: number) => ({ kind: 'value', value });
const def = (p: Program, name: string) => p.definitions.find(d => d.name === name)!;
const exprOf = (p: Program, name: string) => { const d = def(p, name); if (d.kind !== 'value') throw new Error('not a value'); return d.expr; };

/** A function that costs about 200 evaluation steps per call. */
const heavy = 'fn heavy(x) {\n' + Array.from({ length: 40 }, (_, i) => `  a${i + 1} = ${i ? `a${i}` : 'x'} * 1.01 + 1`).join('\n') + '\n  a40\n}\n';
/** The fewest steps with which `v` evaluates. */
function minSteps(text: string, name = 'v'): number {
  const p = program(text);
  expect(p.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  let lo = 1, hi = 100_000;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (createSession(p, { ...DEFAULT_LIMITS, maxSteps: mid }).get(name)?.kind === 'value') hi = mid; else lo = mid + 1;
  }
  return lo;
}
const recordOf = (fields: string[]) => `input n = 1 in 0..10\n${heavy}fn rec(x) { h = heavy(x); { ${fields.map((f, i) => `${f}: h + ${i}`).join(', ')} } }\nr = rec(n)\nv = ${fields.map(f => `r.${f}`).join(' + ')}\n`;

describe('a record-valued call runs once per document record (#351)', () => {
  it('costs about the same with one field read or five', () => {
    const one = minSteps(recordOf(['a']));
    const five = minSteps(recordOf(['a', 'b', 'c', 'd', 'e']));
    // Before #351 every field ran the call again: five fields cost about five times as much.
    expect(five).toBeLessThan(one * 1.5);
  });

  it('runs the prepared call once, not the source alone', () => {
    // At the fewest steps every field reads the source (above). With steps to spare each reads what was prepared for it.
    const steps = (fields: string[]): number => {
      const p = program(recordOf(fields)), budget = new Budget(DEFAULT_LIMITS.maxSteps);
      for (const f of fields) expect(evaluateDisplay(exprOf(p, `r.${f}`), () => ({ kind: 'value', value: 1 }), budget)).toMatchObject({ kind: 'value' });
      return DEFAULT_LIMITS.maxSteps - budget.remaining();
    };
    expect(steps(['a', 'b', 'c'])).toBeLessThan(steps(['a']) * 1.5);
  });

  it('gives the error of a source that a host stops, though the field was prepared without it', () => {
    // 40 levels that fold away, for a host that allows 5 * 4.
    const deep = `${'-('.repeat(40)}1${')'.repeat(40)}`;
    const host = (text: string) => { const p = program(`input n = 1 in 0..10\n${text}`); expect(p.diagnostics).toEqual([]); return createSession(p, { ...DEFAULT_LIMITS, maxDepth: 4 }); };
    const error = { kind: 'error', message: expect.stringContaining('nested too deeply') };
    const own = host(`fn rec(x) { d = ${deep}; { a: x + d, b: x * d } }\nr = rec(n)`);
    expect([own.get('r.a'), own.get('r.b')]).toMatchObject([error, error]);
    // The same for a constant that a field read: here only `c` is too deep.
    const read = host(`fn one(x) { d = ${deep}; d + x }\nc = one(1)\nfn rec(x, y) { { a: x + y, b: x * y } }\nr = rec(n, c)`);
    const through = { kind: 'error', message: 'depends on an error in c' };
    expect([read.get('c'), read.get('r.a'), read.get('r.b')]).toMatchObject([error, through, through]);
  });

  it('shares the call through a destructuring and through nested records', () => {
    const fields = ['a', 'b', 'c', 'd', 'e'];
    const destructured = `input n = 1 in 0..10\n${heavy}fn rec(x) { h = heavy(x); { ${fields.map((f, i) => `${f}: h + ${i}`).join(', ')} } }\n{ ${fields.join(', ')} } = rec(n)\nv = ${fields.join(' + ')}\n`;
    const nested = `input n = 1 in 0..10\n${heavy}fn rec(x) { h = heavy(x); { p: { a: h, b: h + 1 }, q: { c: h + 2, d: h + 3 } } }\nr = rec(n)\nv = r.p.a + r.p.b + r.q.c + r.q.d\n`;
    const one = minSteps(recordOf(['a']));
    expect(minSteps(destructured)).toBeLessThan(one * 1.5);
    expect(minSteps(nested)).toBeLessThan(one * 1.5);
  });

  it('runs a year of a recurrence once: the cost grows with the years, not with years times fields', () => {
    const years = (count: number) => {
      let text = `input rate = 5 in 0..20\n${heavy}fn year(age, b) {\n  c = heavy(b * rate / 100)\n  { age: age, b: b + c, c: c, u: c * 0.5, t: c * 1.5 }\n}\nfn next(y) year(y.age + 1, y.b)\ny0 = year(18, 1000)\n`;
      for (let i = 1; i < count; i++) text += `y${i} = next(y${i - 1})\n`;
      return `${text}v = y${count - 1}.b + y${count - 1}.u + y${count - 1}.t\n`;
    };
    const p = program(years(10));
    expect(p.diagnostics).toEqual([]);
    // Each year's live fields read one call of heavy, so ten years cost about ten calls.
    expect(minSteps(years(10))).toBeLessThan(10 * minSteps(recordOf(['a'])) * 1.3);
  });

  it('keeps a constant field constant and each field its own dependencies', () => {
    const p = program(`input n = 2 in 0..10\nfn pair(x) { { k: 5, live: x * 2, other: n + 1 } }\nr = pair(n)\n{ k, live } = pair(3)`);
    expect(p.diagnostics).toEqual([]);
    expect(exprOf(p, 'r.k').kind).toBe('num');
    expect([...def(p, 'r.k').deps]).toEqual([]);
    expect([...def(p, 'r.live').deps]).toEqual(['n']);
    expect([...def(p, 'r.other').deps]).toEqual(['n']);
    expect([...def(p, 'k').deps]).toEqual([]);
    expect([...def(p, 'live').deps]).toEqual([]);
    const s = createSession(p);
    expect([s.get('r.k'), s.get('r.live'), s.get('r.other'), s.get('k'), s.get('live')]).toEqual([num(5), num(4), num(3), num(5), num(6)]);
    s.set('n', 7);
    expect([s.get('r.k'), s.get('r.live'), s.get('r.other')]).toEqual([num(5), num(14), num(8)]);
  });

  it('keeps an error to the field that has it', () => {
    const p = program('input n = 0 in 0..10\nfn g(x) { { a: 1 / x, b: x + 1, c: x * 2 } }\nr = g(n)');
    const s = createSession(p);
    expect(s.get('r.a')).toMatchObject({ kind: 'error', message: expect.stringContaining('division by zero') });
    expect([s.get('r.b'), s.get('r.c')]).toEqual([num(1), num(0)]);
    s.set('n', 2);
    expect([s.get('r.a'), s.get('r.b'), s.get('r.c')]).toEqual([num(0.5), num(3), num(4)]);
  });

  it('gives the same values as before under a budget too tight for the prepared program', () => {
    const text = recordOf(['a', 'b', 'c']);
    const full = evaluate(program(text)).get('v');
    expect(full).toMatchObject({ kind: 'value' });
    const tight = { ...DEFAULT_LIMITS, maxSteps: minSteps(text) };
    expect(createSession(program(text), tight).get('v')).toEqual(full);
    expect(createSession(program(text), { ...tight, maxSteps: tight.maxSteps - 1 }).get('v')).toMatchObject({ kind: 'error', message: expect.stringContaining('too many steps') });
  });
});
