import { describe, expect, it } from 'vitest';
import { createSession, parse, type Program } from '../src/index.js';
import { LengthAnalysis } from '../src/length-analysis.js';
import { PICKED } from '../src/length-deps.js';
import { arithmetic, comparison } from '../src/length-operators.js';
import { num, type Num, type Value } from '../src/length-values.js';
import { Work } from '../src/length-work.js';
import { programWorld } from '../src/length-world.js';

/** What the rule for each kind of expression gives. `written` programs keep their expressions, which the simplifier would fold. */
const DOC = `input k = 1 in 0..3
input n = 3 in 1..5
input free = 2
input word = "a"
input picks = [1] in 1..9
xs = [1, 2, 3]
ys = range(1, n)
none0 = range(2, 1)
rows = [{ a: 1, zs: [1] }, { a: k, zs: [1, 2] }]
fn twice(x) x * 2
fn pair(x) [x, x + 1]
`;
function program(source: string): Program {
  const p = parse([{ id: 'b', text: DOC + source }]);
  expect(p.diagnostics.filter(d => d.severity === 'error' && !/outside|whole number/.test(d.message)), source).toEqual([]);
  return p;
}
const valueOf = (e: string): Value | undefined => { const p = program(`v = ${e}`), source = p.source ?? p; return new LengthAnalysis(programWorld(source)).doc('v'); };
/** An interval as `lo..hi`, and a length as `#lo..hi`; `!` when both ends are reached, `?` when making it can fail. */
function brief(v: Value | undefined): string {
  if (!v) return 'unknown';
  const text = v.k === 'num' ? `${v.lo}..${v.hi}${v.exact ? '!' : ''}` : v.k === 'arr' ? (v.len ? `#${v.len.min}..${v.len.max}${v.len.exact ? '!' : ''}` : '#') : v.k === 'rec' ? 'record' : 'text';
  return text + (v.safe ? '' : '?');
}

describe('the value of each kind of expression', () => {
  it.each([
    // Names, constants and numbers.
    ['k', '0..3!'], ['free', '-Infinity..Infinity'], ['2.5', '2.5..2.5!'], ['none ?? 1', 'unknown'], ['k ?? 1', '0..3!'],
    // Arithmetic.
    ['-k', '-3..0!'], ['k + n', '1..8!'], ['k - n', '-5..2!'], ['k * n', '0..15!'], ['k + k', '0..6'], ['k / 2', 'unknown'], ['free + 1', '-Infinity..Infinity?'],
    // Tests. The ends of a test are its two results.
    ['k > 3', '0..0!'], ['k >= 0', '1..1!'], ['k > 1', '0..1!'], ['k == 1', '0..1'], ['k == 9', '0..0!'], ['k != 9', '1..1!'], ['k < k', '0..1'], ['not (k > 1)', '0..1!'], ['not 0', '1..1!'], ['not (k + 1)', '0..0!'], ['k in xs', '0..1?'],
    ['k > 1 and n > 2', '0..1'], ['k > 5 and xs[9]', '0..0!'], ['k > 1 and 0', '0..0!'], ['k > 1 or 1', '1..1!'], ['k >= 0 or xs[9]', '1..1!'], ['1 and 2', '1..1!'], ['isNone(k)', '0..1?'],
    // Functions of numbers.
    ['max(k, n)', '1..5!'], ['min(k, 2)', '0..2!'], ['max(k, k)', '0..3'], ['floor(k + 0.5)', '0..3!'], ['round(k * 0.5)', '0..2!'], ['sqrt(k)', 'unknown'], ['twice(k)', '0..6!'], ['sum(xs)', 'unknown'],
    // Arrays. An input in the range of a `range` may not be whole, so that one can fail.
    ['xs', '#3..3!'], ['[k, n]', '#2..2!'], ['[]', '#0..0!'], ['[xs[5]]', '#1..1!?'], ['picks', '#0..256'],
    ['range(1, n)', '#1..5!?'], ['range(k, 2)', '#0..3!?'], ['range(k, k + 4)', '#5..5!?'], ['range(k, k - 1)', '#0..0!?'], ['range(k, k)', '#0..4?'], ['range(1, k * 0.5)', '#0..1!?'], ['range(1, free)', 'unknown'], ['range(1, n * 9000)', '#9000..10000!?'],
    ['for x in ys do x * 2', '#1..5!?'], ['for x in ys if x > 1 then x', '#0..5?'], ['for x in ys if x > 9 then x', '#0..5?'], ['for x in none0 do xs[9]', '#0..0!'], ['for x in ys do if x > 1 then x', '#0..5?'], ['for x in picks do x', '#0..256'],
    ['scan s = 0 for x in ys do s + x', '#1..5!?'], ['fold s = 0 for x in ys do s + x', 'unknown'], ['pair(k)', '#2..2!'],
    ['len(ys)', '1..5!?'], ['len(rows)', '2..2!'], ['len(for x in ys if x > 1 then x)', '0..5?'],
    ['xs[0]', '1..3!'], ['xs[k]', '1..3!?'], ['xs[0.5]', '1..3!?'], ['rows[0].zs', '#1..2'], ['rows[k].a', '0..3?'], ['[xs, ys][0]', '#1..5!?'],
    // Records.
    ['{ a: k, b: 1 }.a', '0..3!'], ['({ a: k, b: 1 } with { a: 7 }).a', '7..7!'], ['({ a: k, b: 1 } with { a: 7 }).b', '1..1!'],
    // One branch or another.
    ['if k > 1 then 1 else 5', '1..5!'], ['if k > 9 then 1 else 5', '5..5!'], ['if k == 1 then 1 else 5', '1..5'], ['if k > 1 then k else 5', '0..5'], ['if k > 1 then 1 else if n > 2 then 2 else 3', '1..3'], ['if k / 1 then 1 else 5', '1..5?'],
    ['if k > 1 then xs else ys', '#1..5!?'], ['if n > 1 then xs else ys', '#1..5?'],
    // Blocks.
    ['{ a = k + 1; b = a * 2; b - a }', '-2..7'], ['{ a = xs[9]; 1 }', '1..1!'],
    // Text has no length that is known, and is an element like any other.
    ['[word, "b"]', '#2..2!'], ['len([text(k, "int")])', '1..1!'], ['len([join(word, "!")])', '1..1!?'],
  ])('%s is %s', (e, value) => {
    expect(brief(valueOf(e))).toBe(value);
  });
});

it('a `range` that is always too long can fail, so nothing that holds it folds', () => {
  expect(brief(valueOf('for x in range(1, 20000) do x + k'))).toBe('#10000..10000!?');
  expect(createSession(program('v = len(for x in range(1, 20000) do x + k)')).get('v')).toMatchObject({ kind: 'error', message: 'range(1, 20000) would have 20000 elements (limit 10000)' });
});

it.each([
  ['an array and its index', '[xs[5]][xs[7]]', [5, 7]],
  ['what a `scan` goes over, its start and its body', 'scan s = xs[7] for x in [xs[5]] do s + x + xs[9]', [5, 7, 9]],
])('reports the problems of %s in this order', (_, e, indexes) => {
  const messages = program(`v = ${e}`).diagnostics.map(d => d.message);
  expect(messages.flatMap(m => /^xs\[(\d)\] is always outside/.exec(m)?.[1] ?? [])).toEqual(indexes.map(String));
});

describe('arithmetic and comparisons of two intervals', () => {
  const ends = [-2, -1, 0, 1, 2], work = new Work(1);
  const intervals = ends.flatMap(lo => ends.filter(hi => hi >= lo).map(hi => num(lo, hi, { int: true, exact: true, safe: true })));
  const values = ({ lo, hi }: Num): number[] => ends.filter(v => v >= lo && v <= hi);

  it.each([['+', (a: number, b: number) => a + b], ['-', (a: number, b: number) => a - b], ['*', (a: number, b: number) => a * b]] as const)('%s has the smallest and the largest result of any two values', (op, apply) => {
    for (const a of intervals) for (const b of intervals) {
      const results = values(a).flatMap(x => values(b).map(y => apply(x, y)));
      const v = arithmetic(op, a, b, work)!;
      expect(v).toMatchObject({ int: true, exact: true, safe: true });
      // 0 and -0 are the same end.
      expect([v.lo + 0, v.hi + 0]).toEqual([Math.min(...results) + 0, Math.max(...results) + 0]);
    }
  });

  it('a comparison is decided when any two values give the same result', () => {
    const holds = { '>': (a: number, b: number) => a > b, '>=': (a: number, b: number) => a >= b, '<': (a: number, b: number) => a < b, '<=': (a: number, b: number) => a <= b, '==': (a: number, b: number) => a === b, '!=': (a: number, b: number) => a !== b };
    for (const op of ['>', '>=', '<', '<=', '==', '!='] as const) for (const a of intervals) for (const b of intervals) {
      const results = new Set(values(a).flatMap(x => values(b).map(y => Number(holds[op](x, y)))));
      expect(comparison(op, a, b, work), `${op} ${JSON.stringify([a, b])}`).toMatchObject({ lo: Math.min(...results), hi: Math.max(...results) });
    }
  });

  it('do not reach their ends when both sides depend on the same input', () => {
    const on = (...names: string[]) => num(0, 1, { exact: true, deps: new Set(names) });
    for (const combine of [(a: Num, b: Num) => arithmetic('+', a, b, work), (a: Num, b: Num) => comparison('<', a, b, work)]) {
      expect(combine(on('x'), on('y'))).toMatchObject({ exact: true, deps: new Set(['x', 'y']) });
      expect(combine(on('x'), on('x', 'y'))).toMatchObject({ exact: false });
      expect(combine(on(PICKED), on(PICKED))).toMatchObject({ exact: true });
    }
    // Which values are equal is not followed.
    expect(comparison('==', on('x'), on('y'), work)).toMatchObject({ exact: false });
  });

  it('can fail past what a number holds, and are unknown without an end', () => {
    const wide = num(1e299, 1e299, { safe: true });
    expect(arithmetic('*', wide, num(1, 2, { safe: true }), work)).toMatchObject({ safe: true });
    expect(arithmetic('*', wide, num(1, 20, { safe: true }), work)).toMatchObject({ safe: false });
    expect(arithmetic('-', num(0, Infinity), num(0, Infinity), work)).toMatchObject({ lo: -Infinity, hi: Infinity });
    expect(arithmetic('+', num(-Infinity, 0), num(Infinity, Infinity), work)).toBeUndefined();
    expect(arithmetic('*', num(0, 1), num(0, Infinity), work)).toBeUndefined();
    expect(arithmetic('/', num(4, 4), num(2, 2), work)).toBeUndefined();
  });
});
