import { CODE_HIGHLIGHT_LIMITS as LIMITS } from '@vchernoy/remark-active/highlight';
import type { CodeBlock } from './highlight-blocks.js';
import { startWorker, type HighlightWorker } from './highlight-exchange.js';
import { color, segmentsFor } from './highlight-reply.js';

/** The pass for a short document: every block at once, one after another, with one worker. */
export async function highlightEagerly(blocks: readonly CodeBlock[], createWorker: () => Worker, signal: AbortSignal): Promise<void> {
  let worker: HighlightWorker | undefined;
  const end = () => worker?.end();
  signal.addEventListener('abort', end, { once: true });
  try {
    const deadline = performance.now() + LIMITS.documentMs;
    const service = worker = startWorker(createWorker);
    for (const [i, block] of blocks.entries()) {
      if (signal.aborted || performance.now() >= deadline) break;
      const reply = await service.ask({ id: i + 1, source: block.source }, Math.min(deadline, performance.now() + LIMITS.perBlockMs), signal);
      if (!reply || signal.aborted || performance.now() >= deadline) break;
      const segments = segmentsFor(block, reply);
      if (segments) color(block.code, segments);
    }
  } finally {
    end();
    signal.removeEventListener('abort', end);
  }
}
