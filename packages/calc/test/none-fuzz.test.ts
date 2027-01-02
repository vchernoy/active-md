/*
 * Missing numbers (#547) over generated programs. For each one, whatever the inputs are:
 * - the simplified program and its source give the same results, so no folding loses or invents a missing number;
 * - a name that gives a missing number is one the analysis said can be missing;
 * - a program without errors never reaches a decision on a missing number.
 */
import { describe, expect, it } from 'vitest';
import { createSession, evaluate, parse, type NameResult } from '../src/index.js';

type Scope = { nums: string[]; sure: string[]; arrs: string[]; fns: string[]; recFns: string[] };
/** A small deterministic generator, so a failure can be replayed from its seed. */
function random(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return n => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) % n; };
}

/** A typed program over two inputs. `careful`: decisions mostly read numbers that are present, so most programs have no error. */
function generate(seed: number, careful: boolean): string {
  const r = random(seed);
  let fresh = 0;
  const pick = <T>(l: readonly T[]): T => l[r(l.length)]!;
  const num = (d: number, s: Scope): string => {
    if (d <= 0) return pick([() => `${r(4)}`, () => pick(s.nums), () => pick(s.nums), () => 'none'])();
    const n = () => num(d - 1, s), b = () => bool(d - 1, s), xs = () => arr(d - 1, s);
    return pick([
      () => `(${n()} ${pick(['+', '-', '*', '/', '%', '^'])} ${n()})`, () => `(-${n()})`, () => `(${n()} ?? ${n()})`, () => `(${n()} ?? ${n()})`,
      () => `${pick(['abs', 'round', 'sqrt'])}(${n()})`, () => `min(${n()}, ${n()})`,
      () => `(if ${b()} then ${n()} else ${n()})`, () => `if(${b()}, ${n()}, ${b()}, ${n()}, ${n()})`,
      () => { const x = pick(s.nums); return `(if isNone(${x}) then ${n()} else ${num(d - 1, { ...s, sure: [...s.sure, x] })})`; },
      () => { const x = pick(s.nums); return `(if not isNone(${x}) and ${bool(d - 1, { ...s, sure: [...s.sure, x] })} then ${num(d - 1, { ...s, sure: [...s.sure, x] })} else ${n()})`; },
      () => s.fns.length ? `${pick(s.fns)}(${n()}, ${n()})` : n(),
      () => `${xs()}[${careful ? r(2) : n()}]`, () => `len(${xs()})`,
      () => { const x = `x${fresh++}`; return `${pick(['sum', 'mean', 'max'])}(for ${x} in ${xs()} if not isNone(${x}) then ${x})`; },
      () => careful ? n() : `sum(${xs()})`,
      () => { const t = `s${fresh++}`, x = `x${fresh++}`; return `(fold ${t} = ${n()} for ${x} in ${xs()} do ${num(d - 1, { ...s, nums: [...s.nums, t, x] })})`; },
      () => { const t = `t${fresh++}`; return `{ ${t} = ${n()}; ${num(d - 1, { ...s, nums: [...s.nums, t] })} }`; },
      () => `{ a: ${n()}, b: ${n()} }.${pick(['a', 'b'])}`,
      () => `({ a: ${n()}, b: ${n()} } with { a: ${n()} }).${pick(['a', 'b'])}`,
      () => { const t = `t${fresh++}`; return `{ ${t} = ${rec(d - 1, s)}; if isNone(${t}.a) then ${n()} else ${num(d - 1, { ...s, nums: [...s.nums, `${t}.a`, `${t}.b`], sure: [...s.sure, `${t}.a`] })} }`; },
    ])();
  };
  const sure = (d: number, s: Scope): string => (careful ? pick([() => `${r(4)}`, () => (s.sure.length ? pick(s.sure) : `${r(4)}`), () => `(${num(d, s)} ?? ${r(4)})`])() : num(d, s));
  const bool = (d: number, s: Scope): string => {
    if (d <= 0) return careful ? `isNone(${pick(s.nums)})` : pick([`isNone(${pick(s.nums)})`, pick(s.nums)]);
    return pick([() => `isNone(${num(d - 1, s)})`, () => `(${sure(d - 1, s)} ${pick(['>', '<=', '==', '!='])} ${sure(d - 1, s)})`, () => `(not ${bool(d - 1, s)})`,
      () => `(${bool(d - 1, s)} ${pick(['and', 'or'])} ${bool(d - 1, s)})`, () => careful ? `(${sure(d - 1, s)} in range(1, 2))` : `(${num(d - 1, s)} in ${arr(d - 1, s)})`])();
  };
  const arr = (d: number, s: Scope): string => {
    if (d <= 0) return pick([() => `[${pick(s.nums)}, ${r(3)}]`, () => 'range(1, 3)', () => `[none, ${pick(s.nums)}, 2]`, () => (s.arrs.length ? pick(s.arrs) : '[1, 2]')])();
    const x = `x${fresh++}`, inner = { ...s, nums: [...s.nums, x] };
    return pick([() => `[${num(d - 1, s)}, ${num(d - 1, s)}]`, () => `(for ${x} in ${arr(d - 1, s)} do ${num(d - 1, inner)})`,
      () => `(for ${x} in ${arr(d - 1, s)} if ${bool(d - 1, inner)} then ${num(d - 1, inner)})`,
      () => { const t = `s${fresh++}`; return `(scan ${t} = ${num(d - 1, s)} for ${x} in ${arr(d - 1, s)} do ${num(d - 1, { ...inner, nums: [...inner.nums, t] })})`; },
      () => `(if ${bool(d - 1, s)} then ${arr(d - 1, s)} else ${arr(d - 1, s)})`])();
  };
  const rec = (d: number, s: Scope): string => pick([() => `{ a: ${num(d, s)}, b: ${num(d, s)} }`, () => `(if ${bool(d, s)} then { a: ${num(d, s)}, b: 1 } else { a: 2, b: ${num(d, s)} })`,
    () => (s.recFns.length ? `${pick(s.recFns)}(${num(d, s)}, ${num(d, s)})` : `{ a: 1, b: ${num(d, s)} }`)])();
  const s: Scope = { nums: ['p', 'q'], sure: ['p', 'q'], arrs: [], fns: [], recFns: [] };
  const lines = ['input p = 0 in 0..3', 'input q = 1 in 0..3'];
  for (let i = 0; i < 9; i++) {
    const name = `v${i}`;
    switch (r(6)) {
      case 0: lines.push(`${name} = ${arr(2, s)}`); s.arrs.push(name); break;
      case 1: lines.push(`${name} = ${rec(1, s)}`); s.nums.push(`${name}.a`, `${name}.b`); break;
      case 2: lines.push(`fn ${name}(m, n) ${num(2, { ...s, nums: [...s.nums, 'm', 'n']})}`); s.fns.push(name); break;
      case 3: lines.push(`fn ${name}(m, n) ${rec(1, { ...s, nums: [...s.nums, 'm', 'n'] })}`); s.recFns.push(name); break;
      default: lines.push(`${name} = ${num(3, s)}`); s.nums.push(name);
    }
  }
  return lines.join('\n');
}

const text = (r: NameResult | undefined): string => JSON.stringify(r?.kind === 'error' ? r.message : r);
const missing = (r: NameResult | undefined): boolean => r?.kind === 'none' || (r?.kind === 'array' && r.items.some(x => x === null));

describe('generated programs with missing numbers', () => {
  const PART = 50;
  const parts = Array.from({ length: 14 }, (_, i) => i * PART);
  /** What the programs of each part had. */
  const seen = new Map<number, { clean: number; found: number }>();

  // In parts (#802): together they can take longer than one test may, when other suites run beside them.
  it.each(parts)('agree with their source and with the analysis, from seed %i', first => {
    let clean = 0, found = 0;
    for (let seed = first; seed < first + PART; seed++) {
      const source = generate(seed, seed % 4 !== 0);
      const p = parse([{ id: 'b', text: source }]);
      const errors = p.diagnostics.filter(d => d.severity === 'error');
      if (!errors.length) clean++;
      expect(p.optional, source).toBeDefined();
      for (const [a, b] of [[0, 1], [2, 0], [3, 3]] as const) {
        const inputs = new Map([['p', a], ['q', b]]);
        const simplified = evaluate(p, inputs), original = evaluate(p.source!, inputs);
        const sessions = [createSession(p), createSession(p.source!)];
        for (const s of sessions) for (const [name, v] of inputs) s.set(name, v);
        for (const [name, info] of p.names) {
          if (info.kind !== 'value' && info.kind !== 'array') continue;
          const [x, y] = info.kind === 'array' ? sessions.map(s => s.get(name)) : [simplified.get(name), original.get(name)];
          const where = () => `seed ${seed}, ${name} at p = ${a}, q = ${b}\n${source}`;
          if (text(x) !== text(y)) expect(text(x), where()).toBe(text(y));
          if (missing(x)) { found++; if (!p.optional!.has(name)) expect.fail(`${name} is missing, against the analysis: ${where()}`); }
          if (!errors.length && x?.kind === 'error' && /missing/.test(x.message)) expect.fail(`${x.message}: ${where()}`);
        }
      }
    }
    seen.set(first, { clean, found });
  });

  it('are still what the generator is for', ({ skip }) => {
    if (seen.size < parts.length) skip('needs all parts');
    const total = (key: 'clean' | 'found') => [...seen.values()].reduce((sum, part) => sum + part[key], 0);
    expect(total('clean')).toBeGreaterThan(400);
    expect(total('found')).toBeGreaterThan(1500);
  });
});
