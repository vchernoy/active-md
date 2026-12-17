import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, createSession, parse } from '../src/index.js';

// A loop over range(0, n) with a live n has no static length, so its cost bound is the most an
// array can hold: one such definition puts the program's bound over the default step budget, and
// the session evaluates the unsimplified graph (#275). Host expressions must still see constants.
const loop = 'input n = 3 in 0..10\ntotal = sum(for i in range(0, n) do sum(for j in range(0, n) do i * j))';
const program = (text: string) => parse([{ id: 'model', text }]);

describe('session constants when the cost bound exceeds the budget', () => {
  it('proves a reference to a constant definition a constant', () => {
    const s = createSession(program(`Single = 1\nlimit = Single * 10 + 2\n${loop}`));
    expect(s.get('total')).toEqual({ kind: 'value', value: 36 });
    expect(s.compile('Single', 'control-attribute')).toMatchObject({ constant: 1, diagnostics: [] });
    expect(s.compile('limit / 2', 'control-attribute')).toMatchObject({ constant: 6, diagnostics: [] });
  });

  it('still refuses what reads an input or a live definition', () => {
    const s = createSession(program(`Single = 1\n${loop}`));
    for (const text of ['n', 'Single + n', 'total']) {
      const c = s.compile(text, 'control-attribute');
      expect(c.constant).toBeUndefined();
      expect(c.deps.size).toBeGreaterThan(0);
    }
  });

  it('still refuses a constant the session budget cannot evaluate', () => {
    // Folded while preparing, under the default budget, but over the session's own budget.
    const p = program(`big = sum(for i in range(0, 2000) do i)\n${loop}`);
    const s = createSession(p, { ...DEFAULT_LIMITS, maxSteps: 1000 });
    expect(s.get('big')).toMatchObject({ kind: 'error' });
    expect(s.compile('big', 'control-attribute').constant).toBeUndefined();
    expect(createSession(p).compile('big', 'control-attribute').constant).toBe(2001000);
  });
});
