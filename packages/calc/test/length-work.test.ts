import { describe, expect, it } from 'vitest';
import { Work } from '../src/length-work.js';

/** How many visits `work` still allows, by making them. */
const left = (work: Work): number => { let n = 0; while (work.visit()) n++; return n; };
/** The same once what was copied is counted. */
const leftAfter = (budget: number, copy: (work: Work) => void): number => {
  const work = new Work(budget);
  copy(work);
  work.countCopies();
  return left(work);
};

describe('the budget of a length analysis', () => {
  it('allows as many visits as it says, and is spent by the next one', () => {
    const work = new Work(3);
    expect([work.visit(), work.visit(), work.visit(), work.isSpent()]).toEqual([true, true, true, false]);
    expect([work.visit(), work.isSpent()]).toEqual([false, true]);
  });

  it('counts a visit for every 64 names copied, 3 for an entry and 12 for a lazy value', () => {
    expect(leftAfter(10, w => w.names(63))).toBe(10);
    expect(leftAfter(10, w => w.names(64))).toBe(9);
    expect(leftAfter(10, w => w.names(64 * 4 + 1))).toBe(6);
    expect(leftAfter(10, w => w.entries(22))).toBe(9);
    expect(leftAfter(10, w => w.entries(21))).toBe(10);
    expect(leftAfter(10, w => w.lazies(5))).toBe(10);
    expect(leftAfter(10, w => w.lazies(6))).toBe(9);
    expect(leftAfter(10, w => w.names(64_000))).toBe(0);
  });

  it('carries the rest over to the next count, but not to the next entry point', () => {
    expect(leftAfter(10, w => { w.names(40); w.countCopies(); w.names(40); })).toBe(9);
    expect(leftAfter(10, w => { w.names(40); w.begin(); w.names(40); })).toBe(10);
  });
});

describe('analyses that are abandoned', () => {
  const visit = (work: Work, n: number): void => { for (let i = 0; i < n; i++) work.visit(); };

  it('gives the visits back, but not those of a name that was finished', () => {
    const work = new Work(100), before = work.mark();
    visit(work, 10);
    const name = work.mark();
    visit(work, 20);
    work.keep(name);
    visit(work, 5);
    work.abandon(before);
    expect(left(work)).toBe(80);
  });

  it('counts a name inside another once', () => {
    const work = new Work(100), before = work.mark(), outer = work.mark();
    visit(work, 1);
    const inner = work.mark();
    visit(work, 10);
    work.keep(inner);
    visit(work, 1);
    work.keep(outer);
    work.abandon(before);
    expect(left(work)).toBe(88);
  });

  it('allows that until the visits made again pass the budget', () => {
    const work = new Work(10);
    for (const more of [true, true, false]) {
      const before = work.mark();
      visit(work, 5);
      work.abandon(before);
      expect(work.canRepeat()).toBe(more);
    }
    // They don't count as visits.
    expect(left(work)).toBe(10);
  });
});

describe('unions of fields', () => {
  it('can be 4,000 deep, and cost as much as a lazy value each', () => {
    const work = new Work(10_000);
    for (let i = 0; i < 4000; i++) expect(work.openUnion()).toBe(true);
    expect(work.openUnion()).toBe(false);
    work.closeUnion();
    expect([work.openUnion(), work.openUnion()]).toEqual([true, false]);
    work.countCopies();
    expect(left(work)).toBe(10_000 - Math.floor(4001 * 12 / 64));
  });
});
