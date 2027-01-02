import { describe, expect, it } from 'vitest';
import { Budget } from '../src/budget.js';
import { PageSteps, withinPage } from '../src/page-steps.js';
import { DEFAULT_LIMITS } from '../src/types.js';
import { failure } from './evaluating.js';

const page = { ...DEFAULT_LIMITS, maxPageSteps: 100 };

describe('the steps of a page', () => {
  it('are spent when more are taken than there are', () => {
    const steps = new PageSteps(10);
    steps.take(8);
    expect([steps.left(), steps.share(), steps.spent(), steps.spent(2), steps.spent(3)]).toEqual([2, .8, false, false, true]);
    steps.take(3);
    expect([steps.left(), steps.spent()]).toEqual([-1, true]);
  });
});

describe('the steps of a pass', () => {
  it('end with the limit of the pass, after which nothing more fits', () => {
    const budget = new Budget(3);
    budget.step(); budget.step(2);
    expect(budget.own()).toBe(0);
    expect(failure(() => budget.step())).toBe('the calculation took too many steps (limit 3)');
    expect(budget.own()).toBe(-1);
  });

  it('count a bound for the pass and the work really done for the page', () => {
    withinPage(page, () => {
      const budget = new Budget(1000);
      budget.step(80, 1);
      expect([budget.own(), budget.remaining()]).toEqual([920, 99]);
    });
  });

  it('end with the page, except for a pass over the whole document, which the page still counts', () => {
    withinPage(page, () => {
      const whole = new Budget(1000, 10, true), other = new Budget(1000);
      whole.step(150);
      expect([whole.own(), whole.remaining(), whole.pageSpent()]).toEqual([850, 850, true]);
      expect(failure(() => other.step())).toBe('the page took too many steps (limit 100)');
    });
  });

  it('take one step of the page for work that the pass refuses', () => {
    withinPage(page, () => {
      expect(failure(() => new Budget(5).step(90))).toBe('the calculation took too many steps (limit 5)');
      expect(new Budget(1000).remaining()).toBe(99);
    });
  });

  it('are those really taken for input metadata, and a trial counts like the pass it is in', () => {
    const metadata = Budget.metadata(100, 10);
    metadata.step(50, 2);
    const trial = metadata.trial(20);
    trial.step(50, 3);
    expect([metadata.own(), trial.own()]).toEqual([98, 17]);
    metadata.enter();
    expect(metadata.trial(20).room()).toBe(9);
  });
});

describe('nesting', () => {
  it('ends with an error that leaves it where it was', () => {
    const budget = new Budget(100, 2);
    budget.enter(); budget.enter();
    expect(failure(() => budget.enter())).toBe('the calculation is nested too deeply (limit 2)');
    expect([budget.nesting(), budget.room(), budget.fitsNesting(0), budget.fitsNesting(1)]).toEqual([2, 0, true, false]);
    budget.leave(); budget.leave(); budget.leave();
    expect(budget.nesting()).toBe(0);
  });
});

describe('the cost of a part of a pass', () => {
  /** A budget that measures, as one with a session's store does. */
  const measuring = (max = 100, nesting = 10) => new Budget(max, nesting, false, false, { } as never);
  const nest = (budget: Budget, levels: number, steps: number) => { for (let i = 0; i < levels; i++) budget.enter(); budget.step(steps); for (let i = 0; i < levels; i++) budget.leave(); };

  it('is its steps, its work and how deep it nests from where it starts, without the nesting of a part inside it', () => {
    const budget = measuring();
    budget.enter();
    nest(budget, 7, 1);
    const outer = budget.mark();
    nest(budget, 6, 3);
    const inner = budget.mark();
    nest(budget, 8, 5);
    expect(budget.since(inner)).toEqual({ steps: 5, work: 5, peakDepth: 8 });
    budget.step(10, 1);
    expect(budget.since(outer)).toEqual({ steps: 18, work: 9, peakDepth: 6 });
  });

  it('can be charged in place of evaluating the part, where it fits', () => {
    const cost = { steps: 20, work: 5, peakDepth: 3 };
    const budget = measuring(50, 4), mark = budget.mark();
    expect(budget.fits(cost)).toBe(true);
    budget.charge(cost);
    expect(budget.since(mark)).toEqual({ ...cost, peakDepth: 0 });
    budget.charge(cost);
    expect(budget.fits(cost)).toBe(false);
    const deep = measuring(50, 4);
    deep.enter(); deep.enter();
    expect(deep.fits(cost)).toBe(false);
    withinPage({ ...page, maxPageSteps: 4 }, () => expect(measuring().fits(cost)).toBe(false));
  });

  it('counts for nothing where the pass has paid for it', () => {
    withinPage({ ...page, maxPageSteps: 4 }, () => {
      const budget = measuring(50, 4), { pass } = budget, prepaid = budget.prepaid();
      nest(prepaid, 1000, 1000);
      expect([prepaid.pass, budget.own(), budget.remaining()]).toEqual([pass, 50, 4]);
    });
  });
});
