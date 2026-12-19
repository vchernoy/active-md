/*
 * session.set recomputes only what a change reaches (#371). Whatever the order of sets and resets,
 * every result must equal a fresh evaluation with the same input values, and each listener call
 * must name exactly the results that changed.
 */
import { describe, expect, it } from 'vitest';
import { createSession, evaluate, parse, type Program, type DisplayResult } from '../src/index.js';

/** A small deterministic generator, so a failure can be replayed. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
}
const same = (a: DisplayResult | undefined, b: DisplayResult | undefined) =>
  a?.kind === b?.kind && (a?.kind === 'value' || a?.kind === 'string' ? Object.is(a.value, (b as typeof a).value) : a?.kind !== 'error' || a.message === (b as typeof a).message);

const recurrence = (years: number) => {
  let s = 'input rate = 5 in 0..20\ninput start = 1000 in 0..5000\nfn year(age, b) { c = b * rate / 100; { age: age, b: b + c, c: c, half: c / 2 } }\nfn next(y) year(y.age + 1, y.b)\ny0 = year(18, start)\n';
  for (let i = 1; i < years; i++) s += `y${i} = next(y${i - 1})\n`;
  return s;
};
const DOCUMENTS: [string, string][] = [
  ['chain and diamond', 'input a = 1 in 0..10\ninput b = 2 in 0..10\nx = a * 2\ny = x + b\nz = x - b\nw = y * z\nk = 7\nm = k + 1'],
  ['branches that stop changing', 'input a = 3 in 0..10\nclamped = min(a, 5)\nflag = if(a > 4, 1, 0)\nafter = flag * 10 + clamped\nzero = after - after'],
  ['errors that come and go', 'input a = 1 in 0..10\ninv = 1 / a\nroot = sqrt(a - 3)\nsum = inv + 1\nboth = root + inv'],
  ['functions and blocks', 'input n = 2 in 0..10\ninput m = 3 in 0..10\nfn f(x, y) { t = x * y; t + x }\nfn g(x) f(x, 2) - 1\np = f(n, m)\nq = g(n)\nr = { u = p + q; u * 2 }'],
  ['records and destructuring', 'input n = 2 in 0..10\nfn pt(x) { s = x * 3; { a: s, b: s + 1, c: 5, d: x } }\nr = pt(n)\n{ a, b } = pt(n + 1)\nv = r.a + r.b + a + b + r.c\nlive = r.d * 2'],
  ['localized result', 'input n = 1 in 0..10\nplan = {label: if n < 5 then "Basic" else "Плюс", rate: n}\nlabel = plan.label\nflag = label == "Basic"'],
  ['a recurrence', recurrence(15)],
];

function check(name: string, text: string, seed: number, steps: number): void {
  const p: Program = parse([{ id: 'b', text }]);
  expect(p.diagnostics.filter(d => d.severity === 'error'), name).toEqual([]);
  const s = createSession(p);
  const names = p.definitions.map(d => d.name);
  const inputs = p.inputs;
  const rand = random(seed);
  const values = new Map(inputs.map(i => [i.name, i.default]));
  let heard: Set<string> | undefined;
  s.subscribe(changed => { heard = new Set(changed); });
  for (let step = 0; step < steps; step++) {
    const before = new Map(names.map(n => [n, s.get(n) as DisplayResult | undefined]));
    heard = undefined;
    if (rand() < 0.1) {
      s.reset();
      for (const i of inputs) values.set(i.name, i.default);
    } else {
      const input = inputs[Math.floor(rand() * inputs.length)]!;
      const { min, max } = input.range ?? { min: 0, max: 10 };
      const value = Math.round(min + rand() * (max - min));
      expect(s.set(input.name, value), name).toBeUndefined();
      values.set(input.name, value);
    }
    const fresh = evaluate(p, values);
    const differs = new Set(names.filter(n => !same(before.get(n), fresh.get(n))));
    for (const n of names) expect(s.get(n), `${name}: ${n} after step ${step}`).toEqual(fresh.get(n));
    expect(heard ?? new Set(), `${name}: change set after step ${step}`).toEqual(differs);
  }
}

describe('session.set recomputes only what a change reaches, with the same results (#371)', () => {
  for (const [name, text] of DOCUMENTS) {
    it(`matches a fresh evaluation after random sets and resets: ${name}`, () => {
      for (const seed of [1, 2, 3]) check(name, text, seed, 60);
    });
  }

  it('recomputes nothing and notifies no one for a value that is already set', () => {
    const s = createSession(parse([{ id: 'b', text: DOCUMENTS[0]![1] }]));
    let calls = 0;
    s.subscribe(() => { calls++; });
    expect(s.set('a', 1)).toBeUndefined();
    s.reset();
    expect(calls).toBe(0);
    expect(s.set('a', 99)).toBe('enter a number from 0 to 10');
    expect(calls).toBe(0);
  });
});

describe('session.set follows reads through array names in the unsimplified program', () => {
  // A program whose static cost is over the host budget runs unsimplified (evaluationProgram).
  // There an array name has no result of its own, so a definition that reads one must depend on
  // what the array reads; otherwise its value stays stale when an input changes.
  const text = 'input n = 3 in 1..10\nlast = 5 - n\nstarts = range(0, last)\nwindows = len(starts)\nfn f(k) len(starts) + k\nviaFn = f(1)\nheavy = sum(for i in range(1, n * 100) do i)';
  it('recomputes a reader of an array when the input it reaches changes', () => {
    const p = parse([{ id: 'b', text }]);
    expect(p.diagnostics).toEqual([]);
    const limits = { maxSourceLength: 100_000, maxDefinitions: 1000, maxSteps: 5000, maxDepth: 200 };
    // The cost bound (10,000 elements for range) is over this budget, so the session runs p.source.
    expect(p.source).toBeDefined();
    const s = createSession(p, limits);
    expect(s.get('windows')).toEqual({ kind: 'value', value: 3 });
    s.set('n', 1);
    expect([s.get('windows'), s.get('viaFn')]).toEqual([{ kind: 'value', value: 5 }, { kind: 'value', value: 6 }]);
    // The same as evaluating from scratch with the new input.
    expect(evaluate(p, new Map([['n', 1]]), limits).get('windows')).toEqual({ kind: 'value', value: 5 });
  });
});
