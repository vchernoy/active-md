import { describe, expect, it } from 'vitest';
import { guardsOf, narrow } from '../src/length-conditions.js';
import { EMPTY, MAYBE_NEVER, SOMETIMES } from '../src/length-deps.js';
import type { Analysis } from '../src/length-rule.js';
import { Env, type Place } from '../src/length-scope.js';
import { known, num, point, type Value } from '../src/length-values.js';
import { Work } from '../src/length-work.js';
import type { Expr, ExprOf, Span } from '../src/types.js';

const span: Span = { block: 'b', start: 0, end: 0, line: 1, column: 1 };
const constant = (value: number): Expr => ({ kind: 'num', value, span });
const ref = (name: string): Expr => ({ kind: 'ref', name, span });
const arrayRef = (name: string): Expr => ({ kind: 'arrayRef', name, cell: {}, span });
const len = (of: Expr): Expr => ({ kind: 'call', fn: 'len', args: [of], span });
const bin = (op: ExprOf<'bin'>['op'], left: Expr, right: Expr): Expr => ({ kind: 'bin', op, left, right, span });
const not = (arg: Expr): Expr => ({ kind: 'not', arg, span });
const work = new Work(1);

/** A place where the array xs has from 1 to 4 elements, as a local, and the document array ds the same. */
const xs: Value = { k: 'arr', len: { min: 1, max: 4, exact: true, deps: new Set(['n']) }, elem: point(7), safe: true };
const place: Place = { env: Env.of([['xs', known(xs)], ['free', known(num(0, 9))]], work), guards: EMPTY, depth: 0, fns: new Set() };
const cx = { work, value: (e: Expr, at: Place) => e.kind === 'num' ? point(e.value) : e.kind === 'arrayRef' ? (at.env.get('@' + e.name, work)?.force(EMPTY) ?? xs)
  : e.kind === 'ref' ? at.env.get(e.name, work)?.force(EMPTY) : undefined } as Analysis;
/** The lengths that xs can have where `c` is `truth`; null when it never is. */
function lengths(c: Expr, truth: boolean, name = 'xs'): readonly [number, number] | null {
  const at = narrow(c, truth, place, cx), v = at && at.env.get(name, work)?.force(EMPTY);
  return v?.k === 'arr' && v.len ? [v.len.min, v.len.max] : null;
}

describe('a test of a length', () => {
  const holds = { '>': (a: number, b: number) => a > b, '>=': (a: number, b: number) => a >= b, '<': (a: number, b: number) => a < b, '<=': (a: number, b: number) => a <= b, '==': (a: number, b: number) => a === b, '!=': (a: number, b: number) => a !== b };

  it('leaves the lengths for which it is true, or false, on either side', () => {
    for (const [op, hold] of Object.entries(holds) as [keyof typeof holds, (a: number, b: number) => boolean][]) for (const k of [-1, 0, 1, 2, 2.5, 4, 5]) for (const truth of [true, false]) {
      const left = [1, 2, 3, 4].filter(n => hold(n, k) === truth), right = [1, 2, 3, 4].filter(n => hold(k, n) === truth);
      const range = (ns: number[]) => (ns.length ? [ns[0], ns[ns.length - 1]] : null);
      expect(lengths(bin(op, len(ref('xs')), constant(k)), truth), `len ${op} ${k} is ${truth}`).toEqual(range(left));
      expect(lengths(bin(op, constant(k), len(ref('xs'))), truth), `${k} ${op} len is ${truth}`).toEqual(range(right));
    }
  });

  it('keeps what else is known, but no longer that the ends are reached', () => {
    const at = narrow(bin('>', len(ref('xs')), constant(2)), true, place, cx)!;
    expect(at.env.get('xs', work)!.force(EMPTY)).toEqual({ ...xs, len: { min: 3, max: 4, exact: false, deps: new Set(['n']) } });
    expect({ ...at, env: place.env }).toEqual(place);
  });

  it('narrows a document array under a name that no local has', () => {
    const test = bin('>=', len(arrayRef('ds')), constant(2));
    expect(lengths(test, true, '@ds')).toEqual([2, 4]);
    expect(narrow(test, true, place, cx)!.env.get('ds', work)).toBeUndefined();
  });

  it('narrows an array nothing is known of, up to the longest there is', () => {
    expect(lengths(bin('>', len(ref('other')), constant(2)), true, '@other')).toEqual([3, 10_000]);
  });
});

describe('a condition', () => {
  const two = bin('>=', len(ref('xs')), constant(2)), three = bin('<=', len(ref('xs')), constant(3));

  it('narrows by each test that must hold, and by none when one of them is enough', () => {
    expect(lengths(bin('and', two, three), true)).toEqual([2, 3]);
    expect(lengths(bin('and', two, three), false)).toEqual([1, 4]);
    expect(lengths(bin('or', two, three), true)).toEqual([1, 4]);
    expect(lengths(bin('or', not(two), not(three)), false)).toEqual([2, 3]);
    expect(lengths(not(not(two)), true)).toEqual([2, 4]);
    expect(lengths(bin('and', two, not(two)), true)).toBeNull();
  });

  it('changes nothing when it tests something else', () => {
    for (const c of [bin('>', ref('free'), constant(1)), bin('>', len(ref('xs')), ref('free')), bin('+', len(ref('xs')), constant(1)), bin('>', len(constant(1)), constant(1)), ref('free')])
      for (const truth of [true, false]) expect(narrow(c, truth, place, cx)).toBe(place);
  });
});

describe('what guards the expressions under a condition', () => {
  it('is what the condition reads and what its value depends on', () => {
    const c = bin('>', ref('a'), len(ref('xs')));
    expect(guardsOf(c, num(0, 1, { deps: new Set(['input']) }), work)).toEqual(new Set(['a', 'xs', 'len()', 'input', SOMETIMES, MAYBE_NEVER]));
    expect(guardsOf(c, undefined, work)).toEqual(new Set(['a', 'xs', 'len()', SOMETIMES, MAYBE_NEVER]));
    // With one value, it lets them run always or never.
    expect(guardsOf(c, point(1), work)).toEqual(new Set(['a', 'xs', 'len()', SOMETIMES]));
  });
});
