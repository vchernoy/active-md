import { describe, expect, it } from 'vitest';
import { disjoint, eachOf, EMPTY, followed, MAYBE_NEVER, namesIn, PICKED, SOMETIMES, union } from '../src/length-deps.js';
import { Work } from '../src/length-work.js';
import type { Expr, Span } from '../src/types.js';
import { written } from './expression-helpers.js';

/** Counts the names that are copied. */
class Counting extends Work {
  copies = 0;
  constructor() { super(1); }
  override names(n: number): void { this.copies += n; }
  override entries(n: number): void { this.copies += 3 * n; }
}
const set = (...names: string[]): Set<string> => new Set(names);

describe('what values depend on', () => {
  it('is copied only when two sets have something to add to each other', () => {
    const work = new Counting(), a = set('x'), b = set('x', 'y');
    expect(union(a, EMPTY, work)).toBe(a);
    expect(union(EMPTY, b, work)).toBe(b);
    expect(union(b, b, work)).toBe(b);
    expect(work.copies).toBe(0);
    expect(union(a, b, work)).toEqual(set('x', 'y'));
    expect(work.copies).toBe(3);
    expect([a, b]).toEqual([set('x'), set('x', 'y')]);
  });

  it('relates two values by what they share, except that both come from an element read by an index', () => {
    expect(disjoint(set('x', 'y'), set('z'))).toBe(true);
    expect(disjoint(set('x', 'y'), set('y'))).toBe(false);
    expect(disjoint(EMPTY, EMPTY)).toBe(true);
    expect(disjoint(set('x', PICKED), set('y', PICKED))).toBe(true);
    expect([followed(set('x', PICKED)), followed(set('x', 'y')), followed(EMPTY)]).toEqual([1, 2, 0]);
  });

  it('guards the body of a loop, which may never run when there may be no elements', () => {
    expect(eachOf({ min: 1 })).toEqual(set(SOMETIMES));
    expect(eachOf({ min: 0 })).toEqual(set(SOMETIMES, MAYBE_NEVER));
    expect(eachOf(undefined)).toEqual(set(SOMETIMES, MAYBE_NEVER));
  });
});

describe('the names in an expression', () => {
  const doc = written(`input k = 1 in 0..9
xs = [1, 2, k]
ys = if len(xs) > 2 and not (k == 3) then { t = k + 1; for x in xs if x > t then x } else scan s = 0 for x in xs do { a: -x, b: s }.a`);

  it('are those of names, arrays and locals, and len', () => {
    expect([...namesIn(doc.of('ys'), new Work(1))].sort()).toEqual(['k', 'len()', 's', 't', 'x', 'xs']);
  });

  it('are read to a depth of 64, and each expression costs an entry', () => {
    const span: Span = { block: 'b', start: 0, end: 0, line: 1, column: 1 };
    const nested = (levels: number): Expr => { let e: Expr = { kind: 'ref', name: 'deep', span }; for (let i = 0; i < levels; i++) e = { kind: 'neg', arg: e, span }; return e; };
    const work = new Counting();
    expect(namesIn(nested(64), work)).toEqual(set('deep'));
    expect(work.copies).toBe(3 * 65);
    expect(namesIn(nested(65), work)).toEqual(set());
    expect(work.copies).toBe(3 * 130);
  });
});
