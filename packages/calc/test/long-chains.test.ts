import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, parse } from '../src/index.js';

/**
 * Long chains of definitions, each built from the one before. A document array reads the array
 * before it through a reference that carries that array's whole expression, so the simplifier's
 * passes saw a tree one level deeper per array and overflowed the stack on long chains.
 */

const errors = (text: string, limits = DEFAULT_LIMITS) => parse([{ id: 'calc', text }], limits).diagnostics.filter(d => d.severity === 'error');
const session = (text: string, limits = DEFAULT_LIMITS) => createSession(parse([{ id: 'calc', text }], limits), limits);
/** `a0 = [1, 2, 3]`, then `n` arrays each made from the one before by `next`, then `uses`. */
const arrays = (n: number, next: (previous: string) => string, uses: string[]) => [
  'a0 = [1, 2, 3]',
  ...Array.from({ length: n }, (_, i) => `a${i + 1} = ${next(`a${i}`)}`),
  ...uses,
].join('\n');
const comprehension = (p: string) => `for x in ${p} do x + 1`;
const big = { ...DEFAULT_LIMITS, maxSourceLength: 1 << 20, maxDefinitions: 10_000 };
const tooDeep = { kind: 'error', message: expect.stringMatching(/nest(ed|s) too deeply/) };

describe('long chains of arrays', () => {
  it('evaluates a moderate chain of comprehensions as before', () => {
    const s = session(arrays(200, comprehension, ['s = sum(a200)', 'first = a200[0]', 'n = len(a200)']));
    expect(s.get('s')).toEqual({ kind: 'value', value: 201 + 202 + 203 });
    expect(s.get('first')).toEqual({ kind: 'value', value: 201 });
    expect(s.get('n')).toEqual({ kind: 'value', value: 3 });
    expect(s.compile('a200[2] * 2').evaluate()).toEqual({ kind: 'value', value: 406 });
  });

  it('reports a chain of 1,500 comprehensions as too deep instead of overflowing the stack', () => {
    const text = arrays(1500, comprehension, ['first = a1500[0]', 'pair = a1500[1] + a1500[2]', 's = sum(a1500)', 'ok = 2']);
    expect(text.length).toBeLessThan(DEFAULT_LIMITS.maxSourceLength);
    const s = session(text);
    expect(s.get('first')).toMatchObject(tooDeep);
    expect(s.get('pair')).toMatchObject(tooDeep);
    expect(s.get('s')).toMatchObject(tooDeep);
    expect(s.get('ok')).toEqual({ kind: 'value', value: 2 });
    expect(s.compile('a1500[0] + 1').evaluate().kind).toBe('error');
  });

  it('reports a chain of 5,000 comprehensions as too deep instead of overflowing the stack', () => {
    const text = arrays(5000, comprehension, ['first = a5000[0]', 'n = len(a5000)', 'fn g(i) a5000[i]', 'ok = 2']);
    // `len` and the function are checked at parse time, `first` when it is evaluated.
    expect(errors(text, big).map(d => d.message)).toEqual([
      'the calculation nests too deeply with the functions it calls (10004 levels, limit 1000)',
      'g nests too deeply with the functions it calls (10005 levels, limit 1000)',
    ]);
    const s = session(text, big);
    expect(s.get('first')).toMatchObject(tooDeep);
    expect(s.get('n')).toMatchObject(tooDeep);
    expect(s.get('ok')).toEqual({ kind: 'value', value: 2 });
  });

  it('simplifies an array read twice by the next one once, not once per path', () => {
    // Each array reads the one before twice, so the expression tree doubles at every level; the
    // simplifier's cost and reference passes used to walk every path (2^n work).
    const text = arrays(100, p => `[${p}[0] + 1, ${p}[1], 2]`, ['first = a100[0]', 's = sum(a100)']);
    const started = Date.now();
    const s = session(text);
    expect(s.get('first')).toEqual({ kind: 'value', value: 101 });
    expect(s.get('s')).toEqual({ kind: 'value', value: 105 });
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});

describe('long chains of arrays in branches', () => {
  const scans = (n: number, uses: string[]) => arrays(n, p => `scan s = 0 for x in ${p} do s + x`, uses);

  it('never simplifies an array only a discarded branch reads', () => {
    // Evaluating a650[0] overflows the stack in the evaluator; simplifying the array in the branch
    // that is never taken used to fold it, and parse threw.
    const text = scans(650, ['b = [a650[0]]', 'c = if 1 then [1] else b', 'result = c[0]']);
    expect(errors(text)).toEqual([]);
    expect(session(text).get('result')).toEqual({ kind: 'value', value: 1 });
  });

  it('leaves unfolded an expression whose evaluation overflows the stack, instead of throwing', () => {
    const text = scans(1500, ['t = 1 + 2']);
    expect(() => parse([{ id: 'calc', text: `${text}\nfirst = a1500[0]` }])).not.toThrow();
    expect(session(text).get('t')).toEqual({ kind: 'value', value: 3 });
  });

  it('simplifies a chain of arrays one branch reads, deeper than the arrays nested at once', () => {
    const text = arrays(300, comprehension, ['c = if 1 then a300 else [0]', 'result = c[0] + c[2]']);
    expect(session(text).get('result')).toEqual({ kind: 'value', value: 301 + 303 });
  });
});

describe('long chains of numbers', () => {
  const numbers = (n: number) => ['input v0 = 1 in 0..10', ...Array.from({ length: n }, (_, i) => `v${i + 1} = v${i} + 1`)].join('\n');

  it('evaluates a chain of 1,999 definitions, the most the default limits allow', () => {
    const s = session(numbers(1999));
    expect(s.get('v1999')).toEqual({ kind: 'value', value: 2000 });
    s.set('v0', 3);
    expect(s.get('v1999')).toEqual({ kind: 'value', value: 2002 });
    expect(s.compile('v1999 * 2').evaluate()).toEqual({ kind: 'value', value: 4004 });
  });

  it('evaluates a chain of 5,000 definitions under raised limits', () => {
    const text = numbers(5000);
    expect(errors(text, big)).toEqual([]);
    const s = session(text, big);
    expect(s.get('v5000')).toEqual({ kind: 'value', value: 5001 });
    s.set('v0', 0);
    expect(s.get('v5000')).toEqual({ kind: 'value', value: 5000 });
  });
});
