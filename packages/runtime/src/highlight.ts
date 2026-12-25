import { CODE_HIGHLIGHT_LIMITS as LIMITS, highlightBytes } from '@vchernoy/remark-active/highlight';
import { validHighlightSegments, type HighlightSegment } from './highlight-protocol.js';

/** Only markers produced by the opt-in renderer may request the fixed Python grammar. */
const SELECTOR = 'pre > code[data-active-highlight="python"]';
const revisions = new WeakMap<ParentNode, AbortController>();
export type HighlightOptions = {
  /** Trusted host factory for a dedicated local Python tokenization worker. Never derived from the document. */
  createWorker: () => Worker;
  /** Abort before replacing, hiding, or unmounting this document. */
  signal?: AbortSignal;
};

function request(worker: Worker, id: number, source: string, deadline: number, signal?: AbortSignal): Promise<{ segments: unknown } | undefined> {
  return new Promise(resolve => {
    let timer: ReturnType<typeof setTimeout>;
    let settled = false;
    const finish = (result?: { segments: unknown }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.removeEventListener('message', message);
      worker.removeEventListener('error', fail);
      worker.removeEventListener('messageerror', fail);
      signal?.removeEventListener('abort', fail);
      resolve(result);
    };
    const message = (event: MessageEvent<unknown>) => {
      const data = event.data as { id?: unknown; segments?: unknown } | null;
      if (signal?.aborted || performance.now() >= deadline) { finish(); return; }
      if (data?.id !== id) return;
      finish({ segments: data.segments });
    };
    const fail = () => finish();
    if (signal?.aborted || performance.now() >= deadline) { resolve(undefined); return; }
    worker.addEventListener('message', message);
    worker.addEventListener('error', fail);
    worker.addEventListener('messageerror', fail);
    signal?.addEventListener('abort', fail, { once: true });
    timer = setTimeout(fail, Math.max(0, deadline - performance.now()));
    try { worker.postMessage({ id, source }); } catch { fail(); }
  });
}

/** The exact text and selection remain authoritative; do not replace a user's ongoing selection. */
function color(code: Element, segments: HighlightSegment[]): void {
  const doc = code.ownerDocument;
  const selection = doc.getSelection();
  if (selection) {
    for (let i = 0; i < selection.rangeCount; i++) {
      if (selection.getRangeAt(i).intersectsNode(code)) return;
    }
  }
  const result = doc.createDocumentFragment();
  for (const [role, value] of segments) {
    if (role === null) result.append(doc.createTextNode(value));
    else {
      const span = doc.createElement('span');
      span.className = 'active-code-' + role; // validated fixed palette; never HTML/CSS from a reply
      span.textContent = value;
      result.append(span);
    }
  }
  code.replaceChildren(result);
}

/**
 * Optional enhancement of an already rendered, mounted author document. The host
 * must approve the resource model, use a trusted fixed worker factory and cancel
 * stale revisions. Failed or unsupported work leaves the literal source untouched.
 * This is NOT a hard process-memory sandbox or a Python interpreter.
 */
export async function highlightCode(root: ParentNode, { createWorker, signal }: HighlightOptions): Promise<void> {
  // A new enhancement on the same host cancels the previous one, even if the
  // caller forgot to abort it. The host still needs to abort on unmount/hide.
  revisions.get(root)?.abort();
  const revision = new AbortController();
  revisions.set(root, revision);
  const cancel = () => revision.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  let worker: Worker | undefined;
  const terminate = () => {
    const current = worker;
    worker = undefined;
    try { current?.terminate(); } catch { /* a failed host worker cannot color the document */ }
  };
  revision.signal.addEventListener('abort', terminate, { once: true });
  try {
    if (revision.signal.aborted) return;
    const candidates: { code: Element; text: ChildNode; source: string }[] = [];
    let bytes = 0;
    for (const code of root.querySelectorAll(SELECTOR)) {
      if (candidates.length >= LIMITS.blocks) break;
      const text = code.firstChild;
      if (!code.isConnected || !text || text.nodeType !== 3 || code.childNodes.length !== 1) continue;
      if (!code.classList.contains('language-python') && !code.classList.contains('language-py')) continue;
      const source = text.nodeValue ?? '';
      const count = highlightBytes(source);
      if (count === undefined || bytes + count > LIMITS.aggregate) continue;
      bytes += count;
      candidates.push({ code, text, source });
    }
    if (!candidates.length || revision.signal.aborted) return;
    const deadline = performance.now() + LIMITS.documentMs;
    const current = worker = createWorker();
    for (let i = 0; i < candidates.length; i++) {
      const { code, text, source } = candidates[i]!;
      if (revision.signal.aborted || performance.now() >= deadline) break;
      const result = await request(current, i + 1, source, Math.min(deadline, performance.now() + LIMITS.perBlockMs), revision.signal);
      if (!result || revision.signal.aborted || performance.now() >= deadline) break;
      if (!code.isConnected || !root.contains(code) || code.firstChild !== text || code.childNodes.length !== 1 ||
        text.nodeValue !== source || code.getAttribute('data-active-highlight') !== 'python' ||
        !validHighlightSegments(result.segments, source)) continue;
      color(code, result.segments);
    }
  } catch { /* missing Worker, policy, rendering errors: plaintext fallback */ }
  finally {
    terminate();
    revision.signal.removeEventListener('abort', terminate);
    signal?.removeEventListener('abort', cancel);
    if (revisions.get(root) === revision) revisions.delete(root);
  }
}
