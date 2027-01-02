import { CODE_HIGHLIGHT_LIMITS as LIMITS, VIEWPORT_HIGHLIGHT_LIMITS as VIEWPORT } from '@vchernoy/remark-active/highlight';
import { findCodeBlocks } from './highlight-blocks.js';
import { highlightEagerly } from './highlight-eager.js';
import { highlightViewport } from './highlight-viewport.js';

const revisions = new WeakMap<ParentNode, AbortController>();
export type HighlightOptions = {
  /** Trusted host factory for a dedicated local Python tokenization worker. Never derived from the document. */
  createWorker: () => Worker;
  /** Abort before replacing, hiding, or unmounting this document. */
  signal?: AbortSignal;
  /** Explicit long-document enhancement. The default remains the original eager bounded pass. */
  mode?: 'viewport';
};

/**
 * Optional enhancement of an already rendered, mounted author document. The host
 * must approve the resource model, use a trusted fixed worker factory and cancel
 * stale revisions. Failed or unsupported work leaves the literal source untouched.
 * This is NOT a hard process-memory sandbox or a Python interpreter.
 */
export async function highlightCode(root: ParentNode, { createWorker, signal, mode }: HighlightOptions): Promise<void> {
  // A new enhancement on the same host cancels the previous one, even if the
  // caller forgot to abort it. The host still needs to abort on unmount/hide.
  revisions.get(root)?.abort();
  const revision = new AbortController();
  revisions.set(root, revision);
  const cancel = () => revision.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  try {
    if (revision.signal.aborted) return;
    // Long mode needs the host's lifetime signal and an actual browser observer. Without them,
    // fall back to the original finite eager pass rather than keeping an invisible observer alive.
    const doc = root.ownerDocument ?? (root.nodeType === 9 ? root as Document : undefined);
    const Observer = mode === 'viewport' && signal ? doc?.defaultView?.IntersectionObserver : undefined;
    const { blocks, bytes } = Observer ? findCodeBlocks(root, VIEWPORT.markers, VIEWPORT.markerBytes)
      : findCodeBlocks(root, LIMITS.blocks, LIMITS.aggregate);
    if (!blocks.length || revision.signal.aborted) return;
    if (Observer && (blocks.length > LIMITS.blocks || bytes > LIMITS.aggregate)) {
      await highlightViewport(blocks, createWorker, revision.signal, Observer);
    } else await highlightEagerly(blocks, createWorker, revision.signal);
  } catch { /* missing Worker, policy, rendering errors: plaintext fallback */ }
  finally {
    signal?.removeEventListener('abort', cancel);
    if (revisions.get(root) === revision) revisions.delete(root);
  }
}
