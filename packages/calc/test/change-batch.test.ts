import { describe, expect, it } from 'vitest';
import { createChangeBatch } from '../src/change-batch.js';
import { createPassBudget } from '../src/pass-budget.js';
import { DEFAULT_LIMITS, type ScalarResult } from '../src/types.js';

describe('a batch of changes', () => {
  function setup(onUpdate: () => void = () => {}) {
    const updates: [string[], number][] = [];
    const batch = createChangeBatch((names, passes) => { updates.push([[...names], passes]); onUpdate(); });
    return { batch, updates };
  }

  it('holds nothing back while none is running', () => {
    const { batch } = setup();
    expect([batch.open(), batch.hold(['a'])]).toEqual([false, false]);
  });

  it('evaluates all changes once, with steps for each call', () => {
    const { batch, updates } = setup();
    expect(batch.run(() => {
      batch.hold(['a', 'b']);
      batch.run(() => { batch.hold(['b', 'c']); });
      expect([batch.open(), updates.length]).toEqual([true, 0]);
      return 'done';
    })).toBe('done');
    expect(updates).toEqual([[['a', 'b', 'c'], 4]]);
    batch.run(() => { for (let i = 0; i < 50; i++) batch.hold(['a']); });
    expect(updates[1]).toEqual([['a'], 10]);
    batch.run(() => {});
    expect(updates).toHaveLength(2);
  });

  it('goes on after changes were evaluated for a reader inside it', () => {
    const { batch, updates } = setup();
    batch.run(() => {
      batch.hold(['a']);
      batch.settle();
      batch.settle();
      expect(batch.open()).toBe(true);
      batch.hold(['b']);
    });
    expect(updates).toEqual([[['a'], 2], [['b'], 2]]);
  });

  it('ends when the host or a listener throws', () => {
    const { batch, updates } = setup(() => { throw new Error('listener'); });
    expect(() => batch.run(() => { batch.hold(['a']); })).toThrow('listener');
    expect(batch.open()).toBe(false);
    expect(() => batch.run(() => { throw new Error('host'); })).toThrow('host');
    expect([batch.open(), updates.length]).toEqual([false, 1]);
  });
});

describe('the steps of an update', () => {
  const limits = { ...DEFAULT_LIMITS, maxSteps: 10 };
  /** Definitions that take these numbers of steps, evaluated within `passes`. */
  const run = (passes: number, ...costs: number[]): string[] => {
    const steps = createPassBudget(limits, passes);
    return costs.map(cost => steps.run((budget): ScalarResult => {
      try { budget.spend(cost); } catch { return { kind: 'error', message: 'out of steps' }; }
      return { kind: 'value', value: cost };
    }).kind);
  };

  it('starts the next pass at the definition that did not fit', () => {
    expect(run(1, 6, 6, 1)).toEqual(['value', 'error', 'error']);
    expect(run(2, 6, 6, 1)).toEqual(['value', 'value', 'value']);
    expect(run(2, 6, 6, 6)).toEqual(['value', 'value', 'error']);
  });

  it('goes on after a definition that no pass can hold', () => {
    expect(run(2, 50, 6)).toEqual(['error', 'value']);
  });
});
