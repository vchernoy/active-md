/*
 * One page's step limit (#661): every expression has its own `maxSteps`, so a page with many heavy ones used to
 * take their sum. `withinPage` counts one render or one update together.
 */
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, pageStepsSpent, parse, withinPage, type Limits } from '../src/index.js';

const PAGE = 'the page took too many steps (limit 5000)';
const limits: Limits = { ...DEFAULT_LIMITS, maxSteps: 2000, maxPageSteps: 5000 };

function session(text: string, own = limits) {
  const program = parse([{ id: 'b', text }], own);
  expect(program.diagnostics).toEqual([]);
  return createSession(program, own);
}
const heavy = (s: ReturnType<typeof session>, i: number) => s.compile(`sum(range(1, n)) + sum(range(1, n)) + ${i}`);
const text = 'input n = 200 in 0..5000\ninput free = 1\nxs = range(1, n)\nlight = free + 1';

describe('withinPage (#661)', () => {
  it('stops the expressions of one pass together, in the order they are evaluated', () => {
    const s = session(text);
    const all = Array.from({ length: 12 }, (_, i) => heavy(s, i));
    // Outside a page each has only its own limit.
    expect(all.map(c => c.evaluate().kind)).toEqual(all.map(() => 'value'));
    const results = withinPage(limits, () => all.map(c => c.evaluate()));
    const first = results.findIndex(r => r.kind === 'error');
    expect(first).toBeGreaterThan(1);
    expect(results.slice(0, first).every(r => r.kind === 'value')).toBe(true);
    expect(results.slice(first).map(r => r.kind === 'error' && r.message)).toEqual(results.slice(first).map(() => PAGE));
    // The next pass starts again, and a small one is not touched.
    expect(withinPage(limits, () => all[11]!.evaluate())).toEqual(all[11]!.evaluate());
  });

  it("keeps an expression's own limit and its message", () => {
    const s = session(text);
    s.set('n', 5000);
    expect(withinPage(limits, () => heavy(s, 0).evaluate())).toMatchObject({ kind: 'error', message: 'the calculation took too many steps (limit 2000)' });
  });

  it('counts nested work for the page around it, and ends with it, also after an exception', () => {
    const s = session(text);
    const c = heavy(s, 0);
    withinPage(limits, () => {
      for (let i = 0; i < 20; i++) withinPage(limits, () => c.evaluate());
      expect(c.evaluate()).toMatchObject({ kind: 'error', message: PAGE });
      expect(pageStepsSpent()).toBe(true);
    });
    expect(pageStepsSpent()).toBe(false);
    expect(() => withinPage(limits, () => { throw new Error('host'); })).toThrow('host');
    expect(c.evaluate().kind).toBe('value');
  });

  it('never keeps an array that failed only because of the page', () => {
    const s = session(text);
    const c = heavy(s, 0);
    withinPage(limits, () => {
      for (let i = 0; i < 20; i++) c.evaluate();
      expect(s.get('xs')).toMatchObject({ kind: 'error', message: PAGE });
    });
    expect(s.get('xs')).toMatchObject({ kind: 'array' });
    // The same for a kept array refreshed by an input change during such a page.
    withinPage(limits, () => {
      for (let i = 0; i < 20; i++) c.evaluate();
      s.set('n', 3);
    });
    expect(s.get('xs')).toMatchObject({ kind: 'array', items: [1, 2, 3] });
  });

  it('never fails a definition because of the page: definitions have one budget of their own', () => {
    const s = session(text);
    const c = heavy(s, 0);
    withinPage(limits, () => {
      for (let i = 0; i < 20; i++) c.evaluate();
      s.set('free', 7);
      expect(s.get('light')).toEqual({ kind: 'value', value: 8 });
      const program = parse([{ id: 'b', text }], limits);
      expect(program.diagnostics).toEqual([]);
      expect(createSession(program, limits).get('light')).toEqual({ kind: 'value', value: 2 });
    });
  });

  it('allows ten times maxSteps, and at least 10,000,000, by default', () => {
    const spent = (own: Limits | undefined) => {
      const s = session('input n = 5000 in 0..5000', DEFAULT_LIMITS);
      const c = s.compile('sum(range(1, n))');
      return withinPage(own, () => {
        for (let i = 0; i < 4000; i++) { const r = c.evaluate(); if (r.kind === 'error') return r.message; }
        return undefined;
      });
    };
    expect(spent(undefined)).toBe('the page took too many steps (limit 10000000)');
    expect(spent({ ...DEFAULT_LIMITS, maxSteps: 50 })).toBe('the page took too many steps (limit 10000000)');
    expect(spent({ ...DEFAULT_LIMITS, maxSteps: 10_000_000 })).toBeUndefined();
  }, 30_000);
});
