import { describe, expect, it } from 'vitest';
import type { Facts } from '../src/simplify-facts.js';
import { createVisits } from '../src/simplify-visits.js';
import type { Expr, Span } from '../src/types.js';

const span: Span = { block: 'b', start: 0, end: 0, line: 1, column: 1 };
const num = (value: number): Expr => ({ kind: 'num', value, span });
const read = (array: Expr): Expr => ({ kind: 'arrayRef', name: 'a', cell: { expr: array }, span });
const wrapped = (e: Expr, levels: number): Expr => { for (let i = 0; i < levels; i++) e = { kind: 'neg', arg: e, span }; return e; };

/** Visits with a rule that adds one to each number and follows references. Counts the visits of each array and the deepest nesting. */
function counting(known: Facts = new Map()) {
  const seen = new Map<Expr, number>();
  let depth = 0, deepest = 0;
  const { visit, array } = createVisits(known, e => {
    depth++;
    deepest = Math.max(deepest, depth);
    try {
      if (e.kind === 'array') { seen.set(e, (seen.get(e) ?? 0) + 1); return { ...e, items: e.items.map(x => visit(x)) }; }
      if (e.kind === 'arrayRef') return { ...e, cell: { expr: array(e.cell.expr!) } };
      if (e.kind === 'neg') return { ...e, arg: visit(e.arg) };
      return e.kind === 'num' ? num(e.value + 1) : e;
    } finally { depth--; }
  });
  return { visit, array, seen, deepest: () => deepest };
}
/** `n` arrays, each of a number and the array before it below `levels` operations. */
function chain(n: number, levels = 0): Expr[] {
  const arrays: Expr[] = [{ kind: 'array', items: [num(0)], span }];
  for (let i = 1; i < n; i++) arrays.push({ kind: 'array', items: [num(i), wrapped(read(arrays[i - 1]!), levels)], span });
  return arrays;
}

describe('simplifying document arrays', () => {
  it('simplifies an array once, for all the expressions against the same facts', () => {
    const known: Facts = new Map();
    const one = counting(known), two = counting(known), [a] = chain(1);
    const done = one.array(a!);
    expect(done).toMatchObject({ items: [{ value: 1 }] });
    expect(one.array(a!)).toBe(done);
    expect(two.array(a!)).toBe(done);
    expect([one.seen.get(a!), two.seen.get(a!)]).toEqual([1, undefined]);
    expect(counting().array(a!)).not.toBe(done);
  });

  it('takes a simplified array for itself when an expression is simplified again (#965)', () => {
    const { array, visit } = counting(), [a, b] = chain(2);
    const inner = array(a!), outer = array(b!);
    expect(array(inner)).toBe(inner);
    expect(array(outer)).toBe(outer);
    expect(visit(read(inner))).toMatchObject({ cell: { expr: { items: [{ value: 1 }] } } });
  });

  it('leaves an array as it is, with those that read it, if nothing changes in it (#925)', () => {
    const ref: Expr = { kind: 'ref', name: 'k', span }, a: Expr = { kind: 'array', items: [ref, { kind: 'neg', arg: ref, span }], span };
    const b: Expr = { kind: 'array', items: [read(a), ref], span }, changed: Expr = { kind: 'array', items: [read(b), num(1)], span };
    const last: Expr = { kind: 'array', items: [read(changed)], span }, { array } = counting();
    expect([a, b, changed, last].map(x => array(x) === x)).toEqual([true, true, false, false]);
    expect(array(changed)).toMatchObject({ items: [{ cell: { expr: b } }, { value: 2 }] });
  });

  it('visits each array of a short chain once', () => {
    const arrays = chain(32), { array, seen } = counting();
    array(arrays[31]!);
    expect(arrays.map(a => seen.get(a))).toEqual(arrays.map(() => 1));
  });

  it('puts off the arrays past 32 in progress, so a long chain does not nest', () => {
    const arrays = chain(5000), { array, deepest } = counting();
    let e = array(arrays[4999]!), length = 1;
    expect(deepest()).toBeLessThanOrEqual(2 * 32);
    // Each array holds the simplified one before it.
    for (;;) {
      if (e.kind !== 'array') throw new Error(e.kind);
      expect(e.items[0]).toMatchObject({ value: 5000 - length + 1 });
      const before = e.items[1];
      if (before?.kind !== 'arrayRef') break;
      e = before.cell.expr!;
      length++;
    }
    expect(length).toBe(5000);
  });

  it('puts off an array that a deep visit reaches, counting all the arrays it is in', () => {
    const arrays = chain(40, 100), { array, deepest } = counting();
    array(arrays[39]!);
    // At most one array's own nesting past the limit of 256 levels.
    expect(deepest()).toBeLessThanOrEqual(256 + 102);
  });

  it('lets any other exception through, and can go on after it', () => {
    let fail = true;
    const [a, b] = chain(2);
    const { visit, array } = createVisits(new Map(), e => {
      if (e.kind === 'num' && fail) throw new Error('out of steps');
      return e.kind === 'array' ? { ...e, items: e.items.map(x => visit(x)) } : e.kind === 'arrayRef' ? { ...e, cell: { expr: array(e.cell.expr!) } } : e;
    });
    expect(() => array(b!)).toThrow('out of steps');
    fail = false;
    expect(array(b!)).toMatchObject({ kind: 'array' });
    expect(array(a!)).toMatchObject({ items: [{ value: 0 }] });
  });
});
