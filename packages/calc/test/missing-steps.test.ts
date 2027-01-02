import { describe, expect, it } from 'vitest';
import { ranOut, Steps } from '../src/missing-steps.js';
import { left } from './missing-parts.js';

/** What `run` throws. */
const thrown = (run: () => void): unknown => { try { run(); } catch (e) { return e; } throw new Error('it ended'); };

describe('the steps of an analysis', () => {
  it('are as many as the limit, and the next one stops it', () => {
    expect(left(new Steps(3))).toBe(3);
    const steps = new Steps(5);
    steps.take(5);
    expect(ranOut(thrown(() => steps.take()))).toBe(true);
  });

  it('are counted before the work, so work that is too much is not started', () => {
    const steps = new Steps(5);
    steps.take(3);
    expect(ranOut(thrown(() => steps.take(3)))).toBe(true);
  });

  it('of an expression of a host are its own', () => {
    const steps = new Steps(10);
    steps.take(4);
    expect(steps.apart(100, () => { steps.take(60); return 'done'; })).toBe('done');
    expect(ranOut(thrown(() => steps.apart(3, () => steps.take(4))))).toBe(true);
    expect(left(steps)).toBe(6);
  });
});

it('running out of JS stack stops an analysis too, and nothing else does', () => {
  const forever = (): number => 1 + forever();
  expect(ranOut(thrown(forever))).toBe(true);
  expect(ranOut(new RangeError('Invalid array length'))).toBe(false);
  expect(ranOut(new Error('a bug'))).toBe(false);
});
