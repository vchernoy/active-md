import { CODE_HIGHLIGHT_LIMITS as LIMITS, VIEWPORT_HIGHLIGHT_LIMITS as VIEWPORT } from '@vchernoy/remark-active/highlight';
import type { CodeBlock } from './highlight-blocks.js';
import type { HighlightBudget } from './highlight-budget.js';
import { startWorker, type HighlightReply, type HighlightWorker } from './highlight-exchange.js';
import { applyReply } from './highlight-reply.js';
import type { WaitingBlocks } from './highlight-waiting.js';

/** `over`: the worker failed or was too slow, or the page is full, so no other burst may follow. */
export type BurstEnd = 'more' | 'over';

/** One worker that colors a few blocks near the viewport and is ended, whatever happens. */
export type Burst = {
  /**
   * `first` is the block that the worker is started for. Calls `ended` once, in the same step in which the
   * worker ends, so that no event finds a burst that is over.
   */
  run(first: CodeBlock, ended: (end: BurstEnd) => void): Promise<void>;
  /** End the worker now and ignore its reply. Another burst may follow. */
  stop(): void;
  /** This block left the viewport: stop if the worker is at work for it. */
  left(code: Element): void;
};

export type BurstDeps = {
  createWorker: () => Worker;
  blocks: Pick<WaitingBlocks, 'next' | 'take' | 'release'>;
  budget: HighlightBudget;
  /** Whether the tab is hidden. */
  hidden(): boolean;
};

const isReady = (reply: HighlightReply | undefined): boolean => reply?.ready === true && reply.segments === null;

export function createBurst({ createWorker, blocks, budget, hidden }: BurstDeps): Burst {
  const controller = new AbortController();
  const { signal } = controller;
  let worker: HighlightWorker | undefined;
  /** The block that the worker is at work for. */
  let demand: Element | undefined;
  const stop = () => {
    controller.abort();
    worker?.end();
  };
  return {
    stop,
    left: code => { if (code === demand) stop(); },
    run: async (first, ended) => {
      const started = performance.now();
      const deadline = started + budget.startBurst();
      const late = () => performance.now() >= deadline;
      let end: BurstEnd = 'more';
      let count = 0, bytes = 0;
      try {
        // A module worker may spend much of a cold request on loading and initialization.
        // Ask for readiness without giving it any source; this is still charged to the same
        // externally bounded burst and cumulative active time, never to a source attempt.
        demand = first.code;
        const service = worker = startWorker(createWorker);
        const ready = await service.ask({ id: 0, ready: true }, Math.min(deadline, started + VIEWPORT.readyMs), signal);
        demand = undefined;
        if (signal.aborted) return;
        if (!isReady(ready) || late()) { end = 'over'; return; }
        while (!signal.aborted && !hidden() && count < LIMITS.blocks && !budget.workSpent()) {
          if (late()) { end = 'over'; return; }
          const block = blocks.next();
          if (!block || bytes + block.bytes > LIMITS.aggregate) return;
          // Take it before the request (so no second attempt), but keep watching it until the reply:
          // `left` can then terminate the worker immediately.
          blocks.take(block);
          demand = block.code;
          count++; bytes += block.bytes;
          budget.spendAttempt(block.bytes);
          const reply = await service.ask({ id: count, source: block.source }, Math.min(deadline, performance.now() + LIMITS.perBlockMs), signal);
          demand = undefined;
          blocks.release(block);
          // Also when the block left the viewport: a reply that comes now is not used.
          if (signal.aborted) return;
          // A timeout/worker failure ends the revision, rather than automatically retrying a
          // broken or expensive worker on every scroll. Invalid replies leave just this block plain.
          if (!reply || late()) { end = 'over'; return; }
          if (!hidden() && !applyReply(block, reply, budget)) { end = 'over'; return; }
        }
      } catch { end = 'over'; /* keep plain text */ }
      finally {
        demand = undefined;
        stop();
        budget.endBurst(performance.now() - started);
        ended(end);
      }
    },
  };
}
