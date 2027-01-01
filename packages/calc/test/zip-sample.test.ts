/*
 * The documented `zip` (docs/CALC-LOOPS.md) stops at the shorter array without a diagnostic (#841).
 * These tests pin that behaviour and the two documented guards: an `assert` on the lengths, which
 * works where the lengths are known before any reader input, and `zipExact` (also in
 * examples/calc-standard-library.md), which reads outside the shorter array.
 */
import { describe, expect, it } from 'vitest';
import { createSession, parse } from '../src/index.js';

const ZIP = 'fn zip(a, b) for i in range(0, min(len(a), len(b)) - 1) do { left: a[i], right: b[i] }';
const run = (text: string, name: string) => {
  const p = parse([{ id: 'r', text }]);
  return { p, value: createSession(p).get(name), errors: p.diagnostics.filter(d => d.severity === 'error') };
};

describe('the documented zip', () => {
  it('pairs arrays of equal length', () => {
    const { p, value } = run(`${ZIP}\nr = for { left, right } in zip([1, 2], [10, 20]) do left * right`, 'r');
    expect(p.diagnostics).toEqual([]);
    expect(value).toEqual({ kind: 'array', items: [10, 40] });
  });

  it('stops at the shorter array, with no diagnostic', () => {
    const { p, value } = run(`${ZIP}\nr = for { left, right } in zip([1, 2], [5]) do left + right`, 'r');
    expect(p.diagnostics).toEqual([]);
    expect(value).toEqual({ kind: 'array', items: [6] });
  });

  it('is guarded by an assertion on constant lengths', () => {
    const guard = `${ZIP}\na = [1, 2, 3]\nb = [10, 20, 30]\nassert len(a) == len(b), "a and b must have the same length"\nr = for { left, right } in zip(a, b) do left + right`;
    const ok = run(guard, 'r');
    expect(ok.errors).toEqual([]);
    expect(ok.value).toEqual({ kind: 'array', items: [11, 22, 33] });
    const unequal = guard.replace('[10, 20, 30]', '[10, 20]'), at = unequal.indexOf('len(a) == len(b)');
    expect(run(unequal, 'r').errors).toEqual([expect.objectContaining({
      message: 'assertion failed: a and b must have the same length (the left side is 3, the right side is 2)',
      span: { block: 'r', start: at, end: at + 'len(a) == len(b)'.length, line: 4, column: 8 },
    })]);
  });
});

describe('the documented zipExact', () => {
  const EXACT = 'fn zipExact(a, b) for i in range(0, max(len(a), len(b)) - 1) do { left: a[i], right: b[i] }';
  const outside = (index: number, elements: number) => expect.objectContaining({
    kind: 'error', message: expect.stringMatching(new RegExp(`^index ${index} is outside the array: it has ${elements} element`)),
  });

  it('pairs arrays of equal length, empty ones too', () => {
    const pairs = run(`${EXACT}\nr = for { left, right } in zipExact([1, 2], [10, 20]) do left * right`, 'r');
    expect(pairs.p.diagnostics).toEqual([]);
    expect(pairs.value).toEqual({ kind: 'array', items: [10, 40] });
    const empty = run(`${EXACT}\nr = sum(for { left, right } in zipExact([], []) do left + right)`, 'r');
    expect(empty.p.diagnostics).toEqual([]);
    expect(empty.value).toEqual({ kind: 'value', value: 0 });
  });

  it.each([['[1, 2, 3]', '[10, 20, 30, 40]', 3, 3], ['[1, 2]', '[5]', 1, 1]])('is an error for the constants %s and %s, with a warning at the call', (a, b, index, elements) => {
    const { p, value } = run(`${EXACT}\nr = for { left, right } in zipExact(${a}, ${b}) do left + right`, 'r');
    expect(p.diagnostics).toEqual([expect.objectContaining({ severity: 'warning', message: expect.stringMatching(/^in zipExact\(…\): \w\[i\] can be outside/), span: expect.objectContaining({ line: 2 }) })]);
    expect(value).toEqual(outside(index, elements));
  });

  it('follows lengths that depend on an input', () => {
    const p = parse([{ id: 'r', text: `${EXACT}\ninput a = [1, 2]\ninput b = [3, 4]\nr = sum(for { left, right } in zipExact(a, b) do left * right)` }]);
    const session = createSession(p);
    expect(p.diagnostics).toEqual([]);
    expect(session.get('r')).toEqual({ kind: 'value', value: 11 });
    session.set('b', [3]);
    expect(session.get('r')).toEqual(outside(1, 1));
    session.set('b', [3, 4, 5]);
    expect(session.get('r')).toEqual(outside(2, 2));
    session.set('a', [1, 2, 3]);
    expect(session.get('r')).toEqual({ kind: 'value', value: 26 });
  });

  it('does not notice a mismatch when the missing element is never used', () => {
    const { p, value } = run(`${EXACT}\nr = for { left, right: _ } in zipExact([1, 2], [5]) do left`, 'r');
    expect(p.diagnostics).toEqual([]);
    expect(value).toEqual({ kind: 'array', items: [1, 2] });
    const filtered = run(`${EXACT}\nr = for { left, right } in zipExact([1, 2, -3], [5, 6]) if left > 0 then left * right`, 'r');
    expect(filtered.p.diagnostics).toEqual([expect.objectContaining({ severity: 'warning' })]);
    expect(filtered.value).toEqual({ kind: 'array', items: [5, 12] });
  });
});
