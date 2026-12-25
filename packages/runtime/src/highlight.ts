import { CODE_HIGHLIGHT_LIMITS as LIMITS, VIEWPORT_HIGHLIGHT_LIMITS as VIEWPORT, highlightBytes } from '@vchernoy/remark-active/highlight';
import { validHighlightSegments, type HighlightSegment } from './highlight-protocol.js';

/** Only markers produced by the opt-in renderer may request the fixed Python grammar. */
const SELECTOR = 'pre > code[data-active-highlight="python"]';
const revisions = new WeakMap<ParentNode, AbortController>();
export type HighlightOptions = {
  /** Trusted host factory for a dedicated local Python tokenization worker. Never derived from the document. */
  createWorker: () => Worker;
  /** Abort before replacing, hiding, or unmounting this document. */
  signal?: AbortSignal;
  /** Explicit long-document enhancement. The default remains the original eager bounded pass. */
  mode?: 'viewport';
};

type HighlightRequest = { id: number; source: string } | { id: 0; ready: true };
type HighlightResponse = { segments: unknown; ready: unknown };

function request(worker: Worker, payload: HighlightRequest, deadline: number, signal?: AbortSignal): Promise<HighlightResponse | undefined> {
  return new Promise(resolve => {
    let timer: ReturnType<typeof setTimeout>;
    let settled = false;
    const finish = (result?: HighlightResponse) => {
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
      const data = event.data as { id?: unknown; segments?: unknown; ready?: unknown } | null;
      if (signal?.aborted || performance.now() >= deadline) { finish(); return; }
      if (data?.id !== payload.id) return;
      finish({ segments: data.segments, ready: data.ready });
    };
    const fail = () => finish();
    if (signal?.aborted || performance.now() >= deadline) { resolve(undefined); return; }
    worker.addEventListener('message', message);
    worker.addEventListener('error', fail);
    worker.addEventListener('messageerror', fail);
    signal?.addEventListener('abort', fail, { once: true });
    timer = setTimeout(fail, Math.max(0, deadline - performance.now()));
    try { worker.postMessage(payload); } catch { fail(); }
  });
}

/** The exact text and selection remain authoritative; do not replace a user's ongoing selection. */
function color(code: Element, segments: HighlightSegment[]): boolean {
  const doc = code.ownerDocument;
  const selection = doc.getSelection();
  if (selection) {
    for (let i = 0; i < selection.rangeCount; i++) {
      if (selection.getRangeAt(i).intersectsNode(code)) return false;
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
  return true;
}

type Candidate = { code: Element; text: ChildNode; source: string; bytes: number };

function stillPlain(root: ParentNode, { code, text, source }: Candidate): boolean {
  return code.isConnected && root.contains(code) && code.firstChild === text && code.childNodes.length === 1 &&
    text.nodeValue === source && code.getAttribute('data-active-highlight') === 'python' &&
    (code.classList.contains('language-python') || code.classList.contains('language-py'));
}

/**
 * Demand-driven pass for a long, explicitly approved document. No eviction or retries: a candidate
 * costs its attempted bytes even if canceled, fails, or is selected. This avoids DOM churn and gives
 * bounded admitted work and inserted DOM (not a browser heap or real-time ceiling). Retain only the fixed
 * candidate list, one bounded visibility set, timer and at most one worker/request.
 */
function highlightViewport(root: ParentNode, candidates: Candidate[], createWorker: () => Worker,
  signal: AbortSignal, Observer: typeof IntersectionObserver): Promise<void> {
  return new Promise(resolve => {
    const doc = candidates[0]!.code.ownerDocument;
    const pending = new Map(candidates.map(c => [c.code, c]));
    const visible = new Set<Element>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let observer: IntersectionObserver | undefined;
    let worker: Worker | undefined;
    let burst: AbortController | undefined;
    let inFlight: Element | undefined;
    let done = false;
    let attempts = 0, bytes = 0, nodes = 0, bursts = 0, activeMs = 0;
    const clearTimer = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
    const stop = () => {
      burst?.abort();
      const current = worker;
      worker = undefined;
      try { current?.terminate(); } catch { /* keep plain text */ }
    };
    const finish = () => {
      if (done) return;
      done = true;
      clearTimer();
      stop();
      observer?.disconnect();
      visible.clear();
      pending.clear();
      doc.removeEventListener('visibilitychange', visibilityChange);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const workExhausted = () => attempts >= VIEWPORT.attempts || bytes >= VIEWPORT.bytes || nodes >= VIEWPORT.domNodes;
    const exhausted = () => workExhausted() || bursts >= VIEWPORT.bursts || activeMs >= VIEWPORT.activeMs;
    const hidden = () => doc.visibilityState === 'hidden';
    const discard = (candidate: Candidate) => {
      pending.delete(candidate.code);
      visible.delete(candidate.code);
      observer?.unobserve(candidate.code);
    };
    const next = () => {
      // Original document order is stable even if observer entries arrive in a different order.
      for (const candidate of pending.values()) {
        if (!visible.has(candidate.code)) continue;
        if (!stillPlain(root, candidate) || bytes + candidate.bytes > VIEWPORT.bytes) { discard(candidate); continue; }
        return candidate;
      }
      return undefined;
    };
    const schedule = () => {
      clearTimer();
      if (done || burst) return;
      if (signal.aborted || exhausted() || !pending.size) { finish(); return; }
      if (hidden()) return;
      if (!next()) { if (!pending.size) finish(); return; }
      // Coalesce scrolling; don't tokenize a fleeting intersection, and rate-limit burst starts.
      timer = setTimeout(() => { timer = undefined; void run(); }, VIEWPORT.delayMs);
    };
    const visibilityChange = () => {
      if (hidden()) { clearTimer(); stop(); }
      else schedule();
    };
    const run = async () => {
      if (done || burst || hidden() || signal.aborted) return;
      if (exhausted() || !pending.size) { finish(); return; }
      const first = next();
      if (!first) { schedule(); return; }
      const current = burst = new AbortController();
      const started = performance.now();
      const deadline = started + Math.min(LIMITS.documentMs, VIEWPORT.activeMs - activeMs);
      let count = 0, total = 0;
      bursts++;
      try {
        // A module worker may spend much of a cold request on loading and initialization.
        // Ask for readiness without giving it any source; this is still charged to the same
        // externally bounded burst and cumulative active time, never to a source attempt.
        inFlight = first.code;
        const service = worker = createWorker();
        const ready = await request(service, { id: 0, ready: true },
          Math.min(deadline, started + VIEWPORT.readyMs), current.signal);
        inFlight = undefined;
        if (done || current.signal.aborted) return;
        if (!ready || ready.ready !== true || ready.segments !== null || performance.now() >= deadline) { finish(); return; }
        while (!done && !current.signal.aborted && !hidden() &&
          count < LIMITS.blocks && !workExhausted()) {
          if (performance.now() >= deadline) { finish(); break; }
          const candidate = next();
          if (!candidate || total + candidate.bytes > LIMITS.aggregate) break;
          // Remove from pending before the request (so no second attempt), but observe the active
          // block until the reply so leaving its viewport can terminate the worker immediately.
          pending.delete(candidate.code);
          inFlight = candidate.code;
          attempts++; bytes += candidate.bytes; total += candidate.bytes; count++;
          const result = await request(service, { id: count, source: candidate.source },
            Math.min(deadline, performance.now() + LIMITS.perBlockMs), current.signal);
          inFlight = undefined;
          const wanted = visible.has(candidate.code);
          discard(candidate);
          if (done || current.signal.aborted) break;
          // A timeout/worker failure ends the revision, rather than automatically retrying a
          // broken or expensive worker on every scroll. Invalid replies leave just this block plain.
          if (!result || performance.now() >= deadline) { finish(); break; }
          if (!wanted || hidden() || !stillPlain(root, candidate) ||
            result.ready !== undefined || !validHighlightSegments(result.segments, candidate.source)) continue;
          const added = result.segments.reduce((n, [role]) => n + (role === null ? 1 : 2), 0);
          if (nodes + added > VIEWPORT.domNodes) { finish(); break; }
          if (color(candidate.code, result.segments)) nodes += added;
        }
      } catch { finish(); }
      finally {
        inFlight = undefined;
        stop();
        burst = undefined;
        activeMs += performance.now() - started;
        if (!done) schedule();
      }
    };
    try {
      observer = new Observer(entries => {
        if (done) return;
        for (const entry of entries) {
          if (!pending.has(entry.target) && entry.target !== inFlight) continue;
          if (entry.isIntersecting) visible.add(entry.target);
          else {
            visible.delete(entry.target);
            if (entry.target === inFlight) stop();
          }
        }
        schedule();
      }, { rootMargin: `${VIEWPORT.nearPx}px 0px` });
      signal.addEventListener('abort', finish, { once: true });
      doc.addEventListener('visibilitychange', visibilityChange);
      if (signal.aborted) { finish(); return; }
      for (const candidate of candidates) observer.observe(candidate.code);
    } catch { finish(); }
  });
}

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
  let worker: Worker | undefined;
  const terminate = () => {
    const current = worker;
    worker = undefined;
    try { current?.terminate(); } catch { /* a failed host worker cannot color the document */ }
  };
  revision.signal.addEventListener('abort', terminate, { once: true });
  try {
    if (revision.signal.aborted) return;
    const candidates: Candidate[] = [];
    let bytes = 0;
    // Long mode needs the host's lifetime signal and an actual browser observer. Without them,
    // fall back to the original finite eager pass rather than keeping an invisible observer alive.
    const doc = root.ownerDocument ?? (root.nodeType === 9 ? root as Document : undefined);
    const Observer = mode === 'viewport' && signal ? doc?.defaultView?.IntersectionObserver : undefined;
    const maxBlocks = Observer ? VIEWPORT.markers : LIMITS.blocks;
    const maxBytes = Observer ? VIEWPORT.markerBytes : LIMITS.aggregate;
    for (const code of root.querySelectorAll(SELECTOR)) {
      if (candidates.length >= maxBlocks) break;
      const text = code.firstChild;
      if (!code.isConnected || !text || text.nodeType !== 3 || code.childNodes.length !== 1) continue;
      if (!code.classList.contains('language-python') && !code.classList.contains('language-py')) continue;
      const source = text.nodeValue ?? '';
      const count = highlightBytes(source);
      if (count === undefined || bytes + count > maxBytes) continue;
      bytes += count;
      candidates.push({ code, text, source, bytes: count });
    }
    if (!candidates.length || revision.signal.aborted) return;
    if (Observer && (candidates.length > LIMITS.blocks || bytes > LIMITS.aggregate)) {
      await highlightViewport(root, candidates, createWorker, revision.signal, Observer);
      return;
    }
    const deadline = performance.now() + LIMITS.documentMs;
    const current = worker = createWorker();
    for (let i = 0; i < candidates.length; i++) {
      const { code, source } = candidates[i]!;
      if (revision.signal.aborted || performance.now() >= deadline) break;
      const result = await request(current, { id: i + 1, source }, Math.min(deadline, performance.now() + LIMITS.perBlockMs), revision.signal);
      if (!result || revision.signal.aborted || performance.now() >= deadline) break;
      if (!stillPlain(root, candidates[i]!) || result.ready !== undefined ||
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
