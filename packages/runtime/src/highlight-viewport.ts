import { VIEWPORT_HIGHLIGHT_LIMITS as VIEWPORT } from '@vchernoy/remark-active/highlight';
import { stillPlain, type CodeBlock } from './highlight-blocks.js';
import { createHighlightBudget } from './highlight-budget.js';
import { createBurst } from './highlight-burst.js';
import { createBurstSchedule } from './highlight-schedule.js';
import { createWaitingBlocks } from './highlight-waiting.js';

/**
 * Demand-driven pass for a long, explicitly approved document. No eviction or retries: a candidate
 * costs its attempted bytes even if canceled, fails, or is selected. This avoids DOM churn and gives
 * bounded admitted work and inserted DOM (not a browser heap or real-time ceiling). Retain only the fixed
 * candidate list, one bounded visibility set, timer and at most one worker/request.
 *
 * Resolves when the pass is over: no work is left, its limits are spent, the worker failed, or `signal` aborted.
 * Rejects if the browser refuses to make the observer; nothing has started then.
 */
export function highlightViewport(blocks: readonly CodeBlock[], createWorker: () => Worker,
  signal: AbortSignal, Observer: typeof IntersectionObserver): Promise<void> {
  return new Promise(resolve => {
    const doc = blocks[0]!.code.ownerDocument;
    const hidden = () => doc.visibilityState === 'hidden';
    const budget = createHighlightBudget();
    const waiting = createWaitingBlocks(blocks, {
      usable: block => stillPlain(block) && budget.admits(block.bytes),
      forget: code => observer.unobserve(code),
    });
    const schedule = createBurstSchedule({
      hidden,
      next: waiting.next,
      exhausted: () => budget.spent() || waiting.isEmpty(),
      createBurst: () => createBurst({ createWorker, blocks: waiting, budget, hidden }),
      finish: () => finish(),
    });
    const observer = new Observer(entries => {
      for (const { target, isIntersecting } of entries) {
        waiting.moved(target, isIntersecting);
        if (!isIntersecting) schedule.left(target);
      }
      schedule.review();
    }, { rootMargin: `${VIEWPORT.nearPx}px 0px` });
    const visibilityChange = () => {
      if (hidden()) schedule.pause();
      else schedule.review();
    };
    /** The end, whatever the reason. It comes once: a closed schedule doesn't ask for it, and the abort is no longer heard. */
    const finish = () => {
      schedule.close();
      observer.disconnect();
      waiting.clear();
      doc.removeEventListener('visibilitychange', visibilityChange);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    signal.addEventListener('abort', finish, { once: true });
    doc.addEventListener('visibilitychange', visibilityChange);
    if (signal.aborted) { finish(); return; }
    try { for (const { code } of blocks) observer.observe(code); } catch { finish(); }
  });
}
