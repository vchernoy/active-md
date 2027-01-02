import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { VIEWPORT_HIGHLIGHT_LIMITS as VIEWPORT } from '@vchernoy/remark-active/highlight';
import type { CodeBlock } from '../src/highlight-blocks.js';
import type { Burst, BurstEnd } from '../src/highlight-burst.js';
import { createBurstSchedule } from '../src/highlight-schedule.js';
import { useFakeClock } from './highlight-fakes.js';

beforeEach(() => { useFakeClock(); });
afterEach(() => { vi.useRealTimers(); });

const block = { source: 'a\n' } as CodeBlock;
const quiet = VIEWPORT.delayMs;

/** A schedule whose bursts run until the test ends them. */
function scheduled() {
  const page = { hidden: false, next: block as CodeBlock | undefined, exhausted: false, /** Called once, by the next look for a block. */ onNext: undefined as (() => void) | undefined };
  const bursts: { first: CodeBlock; end(end: BurstEnd): void; stop: ReturnType<typeof vi.fn>; left: ReturnType<typeof vi.fn> }[] = [];
  const finish = vi.fn(() => { plan.close(); });
  const createBurst = (): Burst => {
    const stop = vi.fn(), left = vi.fn();
    return { stop, left, run: async (first, ended) => { bursts.push({ first, end: ended, stop, left }); } };
  };
  const plan = createBurstSchedule({
    hidden: () => page.hidden, next: () => { const call = page.onNext; page.onNext = undefined; call?.(); return page.next; }, exhausted: () => page.exhausted, createBurst, finish,
  });
  return { page, bursts, finish, plan };
}

it('starts a burst after a quiet time, counted from the last review', () => {
  const { bursts, plan } = scheduled();
  plan.review();
  vi.advanceTimersByTime(quiet - 1);
  plan.review();
  vi.advanceTimersByTime(quiet - 1);
  expect(bursts).toHaveLength(0);
  vi.advanceTimersByTime(1);
  expect(bursts.map(({ first }) => first)).toEqual([block]);
});

it('runs one burst at a time, and waits again after it', () => {
  const { bursts, plan } = scheduled();
  plan.review();
  vi.advanceTimersByTime(quiet);
  plan.review();
  vi.advanceTimersByTime(quiet * 5);
  expect(bursts).toHaveLength(1);
  bursts[0]!.end('more');
  vi.advanceTimersByTime(quiet - 1);
  expect(bursts).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(bursts).toHaveLength(2);
});

it('waits for the next review when no block is near the viewport, also if it left during the quiet time', () => {
  const { page, bursts, finish, plan } = scheduled();
  page.next = undefined;
  plan.review();
  expect(vi.getTimerCount()).toBe(0);
  page.next = block;
  plan.review();
  page.next = undefined;
  vi.advanceTimersByTime(quiet);
  expect(bursts).toHaveLength(0);
  expect(finish).not.toHaveBeenCalled();
});

it('starts one burst, or none after the end, when looking for a block brings a review or the end', () => {
  const once = scheduled();
  once.plan.review();
  once.page.onNext = () => { once.plan.review(); };
  vi.advanceTimersByTime(quiet);
  expect(vi.getTimerCount()).toBe(0);
  vi.advanceTimersByTime(quiet * 2);
  expect(once.bursts).toHaveLength(1);
  const twice = scheduled();
  twice.page.onNext = () => { twice.plan.review(); };
  twice.plan.review();
  vi.advanceTimersByTime(quiet * 3);
  expect(twice.bursts).toHaveLength(1);
  const over = scheduled();
  over.plan.review();
  over.page.onNext = () => { over.plan.close(); };
  vi.advanceTimersByTime(quiet * 3);
  expect(over.bursts).toHaveLength(0);
  expect(vi.getTimerCount()).toBe(0);
});

it('still starts for a block that came near while it looked for one and found none', () => {
  const { page, bursts, plan } = scheduled();
  plan.review();
  page.onNext = () => { plan.review(); page.next = undefined; };
  vi.advanceTimersByTime(quiet);
  expect(bursts).toHaveLength(0);
  page.next = block;
  vi.advanceTimersByTime(quiet);
  expect(bursts).toHaveLength(1);
});

it('starts nothing in a hidden tab, and stops what runs or waits', () => {
  const { page, bursts, plan } = scheduled();
  page.hidden = true;
  plan.review();
  expect(vi.getTimerCount()).toBe(0);
  page.hidden = false;
  plan.review();
  plan.pause();
  expect(vi.getTimerCount()).toBe(0);
  plan.review();
  page.hidden = true; // no event came yet
  vi.advanceTimersByTime(quiet);
  expect(bursts).toHaveLength(0);
  page.hidden = false;
  plan.review();
  vi.advanceTimersByTime(quiet);
  plan.pause();
  expect(bursts[0]!.stop).toHaveBeenCalledTimes(1);
  page.hidden = true;
  bursts[0]!.end('more');
  expect(vi.getTimerCount()).toBe(0);
});

it('tells the burst which block left the viewport', () => {
  const { bursts, plan } = scheduled();
  const code = {} as Element;
  plan.left(code);
  plan.review();
  vi.advanceTimersByTime(quiet);
  plan.left(code);
  expect(bursts[0]!.left.mock.calls).toEqual([[code]]);
  bursts[0]!.end('more');
  plan.left(code);
  expect(bursts[0]!.left).toHaveBeenCalledTimes(1);
});

it('finishes when nothing is left, before or after looking for a block, and also in a hidden tab', () => {
  const spent = scheduled();
  spent.page.exhausted = true;
  spent.page.hidden = true;
  spent.plan.review();
  expect(spent.finish).toHaveBeenCalledTimes(1);

  // Looking for a block drops those that can't be colored any more, here the last one.
  const next = vi.fn(() => { exhausted = true; return undefined; });
  const finish = vi.fn();
  let exhausted = false;
  createBurstSchedule({ hidden: () => false, next, exhausted: () => exhausted, createBurst: vi.fn(), finish }).review();
  expect(next).toHaveBeenCalledTimes(1);
  expect(finish).toHaveBeenCalledTimes(1);
});

it('finishes once after a burst that gave up, and starts no other', () => {
  const { bursts, finish, plan } = scheduled();
  plan.review();
  vi.advanceTimersByTime(quiet);
  bursts[0]!.end('over');
  expect(finish).toHaveBeenCalledTimes(1);
  plan.review();
  vi.advanceTimersByTime(quiet);
  expect(bursts).toHaveLength(1);
  expect(finish).toHaveBeenCalledTimes(1);
});

it.each<BurstEnd>(['more', 'over'])('does nothing after it was closed, whatever its last burst says (%s)', end => {
  const waiting = scheduled();
  waiting.plan.review();
  waiting.plan.close();
  expect(vi.getTimerCount()).toBe(0);

  const { page, bursts, finish, plan } = scheduled();
  plan.review();
  vi.advanceTimersByTime(quiet);
  plan.close();
  expect(bursts[0]!.stop).toHaveBeenCalledTimes(1);
  bursts[0]!.end(end);
  page.exhausted = true;
  plan.review();
  expect(vi.getTimerCount()).toBe(0);
  expect(finish).not.toHaveBeenCalled();
});

it('can stop a burst while it starts', () => {
  const stop = vi.fn();
  const plan = createBurstSchedule({
    hidden: () => false, next: () => block, exhausted: () => false, finish: vi.fn(),
    createBurst: () => ({ stop, left: vi.fn(), run: async (_, ended) => { plan.close(); ended('more'); } }),
  });
  plan.review();
  vi.advanceTimersByTime(quiet);
  expect(stop).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});
