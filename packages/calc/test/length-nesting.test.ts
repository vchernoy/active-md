import { describe, expect, it } from 'vitest';
import { EMPTY } from '../src/length-deps.js';
import { Nesting, type Home } from '../src/length-nesting.js';
import { deeper, Env, type Place } from '../src/length-scope.js';
import { point, type Lazy, type Value } from '../src/length-values.js';
import { Work } from '../src/length-work.js';
import type { Expr, Span } from '../src/types.js';

const span: Span = { block: 'b', start: 0, end: 0, line: 1, column: 1 };
const num = (value: number): Expr => ({ kind: 'num', value, span });
const ref = (name: string): Expr => ({ kind: 'ref', name, span });
const sum = (left: Expr, right: Expr): Expr => ({ kind: 'bin', op: '+', left, right, span });
const top: Place = { env: Env.of([], new Work(1)), guards: EMPTY, depth: 0, fns: new Set() };

/** An analysis of numbers, sums and the names in `names`. Counts the expressions analysed, and how many of them were inside one another. */
function counting(budget = 1_000_000) {
  const names = new Map<string, Lazy>(), seen: string[] = [];
  let live = 0, deepest = 0, analysed = 0;
  const work = new Work(budget);
  const value = (e: Expr, at: Place): Value | undefined => {
    if (!nesting.enter(at.depth)) return undefined;
    deepest = Math.max(deepest, ++live);
    analysed++;
    try {
      if (e.kind === 'num') return point(e.value);
      if (e.kind === 'ref') { seen.push(e.name); return names.get(e.name)?.force(at.guards); }
      if (e.kind !== 'bin') throw new Error(`no rule for ${e.kind}`);
      const a = value(e.left, deeper(at)), b = value(e.right, deeper(at));
      return a?.k === 'num' && b?.k === 'num' ? point(a.lo + b.lo) : undefined;
    } finally { live--; nesting.leave(); }
  };
  const nesting = new Nesting(work, value);
  /** `v0 = 0`, and `n` names after it, each one more than the one before. Gives the last. */
  const chain = (n: number, home?: Home): Expr => {
    names.set('v0', nesting.lazy(num(0), top, home));
    for (let i = 1; i <= n; i++) names.set(`v${i}`, nesting.lazy(sum(ref(`v${i - 1}`), num(1)), top, home));
    return ref(`v${n}`);
  };
  return { value, nesting, names, chain, seen, deepest: () => deepest, analysed: () => analysed };
}

describe('the nesting of a length analysis', () => {
  it('follows an expression for 64 levels', () => {
    const { nesting } = counting();
    expect([nesting.enter(64), nesting.enter(65)]).toEqual([true, false]);
  });

  it('holds 400 expressions at once', () => {
    const { nesting } = counting();
    for (let i = 0; i < 400; i++) expect(nesting.enter(0)).toBe(true);
    expect(nesting.enter(0)).toBe(false);
    nesting.leave();
    expect(nesting.enter(0)).toBe(true);
  });

  it('stops at the budget', () => {
    const { nesting } = counting(2);
    expect([nesting.enter(0), nesting.enter(0), nesting.enter(0)]).toEqual([true, true, false]);
  });
});

describe('a lazy value', () => {
  it('is analysed when it is first read, once', () => {
    const { value, nesting, names, seen } = counting();
    names.set('inner', nesting.lazy(num(4), top)).set('outer', nesting.lazy(ref('inner'), top));
    expect(seen).toEqual([]);
    expect(nesting.start(() => value(sum(ref('outer'), ref('outer')), top))).toEqual(point(8));
    expect(seen).toEqual(['outer', 'inner', 'outer']);
  });

  it('is under the guards of its place and of the one that reads it', () => {
    const { nesting, names, value } = counting(), guards: string[][] = [];
    names.set('probe', { force: g => { guards.push([...g]); return undefined; } }).set('v', nesting.lazy(ref('probe'), { ...top, guards: new Set(['made']) }));
    nesting.start(() => value(ref('v'), { ...top, guards: new Set(['read']) }));
    expect(guards).toEqual([['made', 'read']]);
  });

  it('is unknown while it is analysed, so one that reads itself ends', () => {
    const { nesting, names, value } = counting();
    names.set('v', nesting.lazy(sum(ref('v'), num(1)), top));
    expect(nesting.start(() => value(ref('v'), top))).toBeUndefined();
  });

  it('can be read again after an exception, which goes through', () => {
    const { nesting, names, value } = counting();
    let fail = true;
    names.set('probe', { force: () => { if (fail) throw new Error('out of order'); return point(1); } }).set('v', nesting.lazy(ref('probe'), top));
    expect(() => nesting.start(() => value(ref('v'), top))).toThrow('out of order');
    fail = false;
    expect(nesting.start(() => value(ref('v'), top))).toEqual(point(1));
  });
});

describe('a chain of lazy values', () => {
  /** At most what one value puts on top of the 64 that are not put off. */
  const SHALLOW = 64 + 2;

  it('does not nest when they are the locals of a block', () => {
    const { nesting, chain, value, deepest, analysed } = counting(), home = nesting.home(), last = chain(5000, home);
    expect(nesting.start(() => nesting.from(home, () => value(last, top)))).toEqual(point(5000));
    expect(deepest()).toBeLessThanOrEqual(SHALLOW);
    // Three expressions in each, and each link once more than that at most.
    expect(analysed()).toBeLessThanOrEqual(2 * 3 * 5000);
  });

  it('does not nest when they were made in a name that is remembered', () => {
    const { nesting, chain, value, deepest } = counting();
    const last = nesting.start(() => nesting.remembered(() => chain(5000), () => { throw new Error('not deep'); }));
    expect(nesting.start(() => value(last, top))).toEqual(point(5000));
    expect(deepest()).toBeLessThanOrEqual(SHALLOW);
  });

  it('nests up to the limit when what made them is not finished: starting again would make them again', () => {
    const { nesting, chain, value, deepest } = counting();
    const read = (n: number): Value | undefined => nesting.start(() => nesting.remembered(() => value(chain(n), top), () => {}));
    expect(read(190)).toEqual(point(190));
    expect(deepest()).toBe(2 * 190 + 2);
    expect(read(200)).toBeUndefined();
    expect(deepest()).toBe(400);
  });

  it('nests when its block is finished and nothing remembers the block', () => {
    const { nesting, chain, value, deepest } = counting(), home = nesting.home(), last = chain(190, home);
    nesting.start(() => nesting.from(home, () => undefined));
    expect(nesting.start(() => value(last, top))).toEqual(point(190));
    expect(deepest()).toBe(2 * 190 + 2);
  });

  it('makes at most as many visits again as the budget, however often values are put off', () => {
    const before = Array.from({ length: 50 }, () => num(0)).reduce((a, b) => sum(a, b), num(0));
    for (const budget of [100, 1000, 3000]) {
      const { nesting, names, value, analysed } = counting(budget), home = nesting.home();
      names.set('v0', nesting.lazy(num(0), top, home));
      // Each does work before it reads the one before it, so putting that off costs the work again.
      for (let i = 1; i <= 3000; i++) names.set(`v${i}`, nesting.lazy(sum(before, ref(`v${i - 1}`)), top, home));
      expect(nesting.start(() => nesting.from(home, () => value(ref('v3000'), top)))).toBeUndefined();
      // One more attempt can start before the count is checked.
      expect(analysed()).toBeLessThanOrEqual(3 * budget);
    }
  });
});

describe('a document name read too deep', () => {
  it('is analysed from the entry point, and then what reads it again', () => {
    const { nesting, names, value } = counting(), log: string[] = [];
    let known: Value | undefined;
    const name = (): Value | undefined => known ?? nesting.remembered(() => { log.push('analysed'); return known = point(1); }, () => { log.push('again'); name(); });
    names.set('name', { force: name });
    const nested = Array.from({ length: 63 }, () => num(0)).reduce<Expr>((e, zero) => sum(e, zero), ref('name'));
    expect(nesting.start(() => value(nested, top))).toEqual(point(1));
    expect(log).toEqual(['again', 'analysed']);
  });

  it('is analysed in place when it is not', () => {
    const { nesting } = counting();
    expect(nesting.start(() => nesting.remembered(() => 'here', () => { throw new Error('put off'); }))).toBe('here');
  });
});

it('an analysis can start inside another, from the entry point of that one', () => {
  const { nesting, value } = counting();
  expect(nesting.start(() => nesting.start(() => value(num(1), top)))).toEqual(point(1));
  expect(() => nesting.start(() => { throw new Error('stop'); })).toThrow('stop');
  expect(nesting.start(() => value(num(2), top))).toEqual(point(2));
});
