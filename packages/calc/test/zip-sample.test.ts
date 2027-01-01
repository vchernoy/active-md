/*
 * The documented `zip` (docs/CALC-LOOPS.md, examples/calc-standard-library.md) stops at the shorter
 * array without a diagnostic (#841). These tests pin that behaviour and the documented guard: an
 * `assert` on the lengths, which works where the lengths are known before any reader input.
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
