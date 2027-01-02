import { VIEWPORT_HIGHLIGHT_LIMITS as VIEWPORT } from '@vchernoy/remark-active/highlight';
import type { CodeBlock } from './highlight-blocks.js';
import type { Burst } from './highlight-burst.js';

/** When bursts start: after a quiet time, one at a time, and not in a hidden tab. */
export type BurstSchedule = {
  /** Something changed on the page: if there is work, the quiet time starts again. */
  review(): void;
  /** This block left the viewport: a burst that is at work for it stops. */
  left(code: Element): void;
  /** The tab is hidden: stop the burst, and start none until the next review. */
  pause(): void;
  /** Stop the burst, and never start another one. */
  close(): void;
};

export type BurstScheduleDeps = {
  hidden(): boolean;
  /** The block that a burst would start with. */
  next(): CodeBlock | undefined;
  /** Whether no burst can follow, now or later. */
  exhausted(): boolean;
  createBurst(): Burst;
  /** There is nothing left to do. Not called once the schedule is closed. */
  finish(): void;
};

export function createBurstSchedule({ hidden, next, exhausted, createBurst, finish }: BurstScheduleDeps): BurstSchedule {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let burst: Burst | undefined;
  let closed = false;

  /** The block to start with, if a burst may run now. */
  const first = (): CodeBlock | undefined => {
    if (exhausted()) { finish(); return undefined; }
    if (hidden()) return undefined;
    const block = next();
    // Looking for it can drop the last blocks.
    if (!block && exhausted()) finish();
    return block;
  };
  const clearTimer = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
  const pause = () => {
    clearTimer();
    burst?.stop();
  };
  const review = () => {
    clearTimer();
    if (closed || burst) return;
    // Coalesce scrolling; don't tokenize a fleeting intersection, and rate-limit burst starts.
    if (first()) timer = setTimeout(start, VIEWPORT.delayMs);
  };
  const start = () => {
    timer = undefined;
    const block = first();
    // An observer that answers at once while a block is dropped has called this schedule in the meantime. It can have
    // ended the pass, or set a timer: that one goes on only if nothing starts here.
    if (!block || closed || burst) return;
    clearTimer();
    // Known before it runs: the host's worker factory can already end the pass.
    burst = createBurst();
    void burst.run(block, end => {
      burst = undefined;
      if (closed) return;
      if (end === 'over') finish();
      else review();
    });
  };
  return {
    review,
    left: code => burst?.left(code),
    pause,
    close: () => { closed = true; pause(); },
  };
}
