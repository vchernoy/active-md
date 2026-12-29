// The page side of bounded rendering. It imports only types from the renderer, so the parser stays in
// the Worker chunk, and there is no code path that renders on the calling thread.
import type { RenderOptions } from '@vchernoy/remark-active';
import {
  RENDER_WORKER_LIMITS, sourceFits,
  type RenderOutcome, type RenderReply, type RenderRequest, type RenderWorkerLimits,
} from './render-protocol.js';

export { RENDER_WORKER_LIMITS, type RenderFailure, type RenderOutcome, type RenderPayload, type RenderWorkerLimits } from './render-protocol.js';

export type RenderClientOptions = Partial<RenderWorkerLimits> & {
  /**
   * Trusted host factory for a dedicated module Worker whose entry calls `serveRender(self)`.
   * Never derived from a document.
   */
  createWorker: () => Worker;
};

export type RenderMode = {
  /** Omit HTML from the Worker reply payload when the caller only needs messages and quiz metadata. */
  diagnosticsOnly?: boolean;
};

export type RenderClient = {
  /**
   * Render in the Worker. One render at a time: a different request terminates the running one,
   * which resolves as `cancelled`. It never throws or rejects and never renders on this thread.
   * `markdown` that isn't a string gives `render-error` and leaves a running render alone.
   */
  render(markdown: string, options?: RenderOptions, mode?: RenderMode): Promise<RenderOutcome>;
  /** Terminate the running render, if any. */
  cancel(): void;
  /** Cancel, terminate an idle Worker and forget the cached result, e.g. on unmount. A later render starts a new Worker. */
  close(): void;
};

type Pending = {
  key: string;
  markdown: string;
  request: RenderRequest;
  resolve: (value: RenderOutcome) => void;
  result: Promise<RenderOutcome>;
  timer?: ReturnType<typeof setTimeout>;
  deadline?: number;
};

/** The largest delay a timer takes; a larger one would fire at once. */
const MAX_TIMER_MS = 2_147_483_647;

/** Sort plain-object keys recursively so equal option objects produce the same cache key. */
function canonicalizeForKey(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value !== 'object' || value === null) return value;
  if (seen.has(value)) throw new TypeError('circular option value');
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map(item => canonicalizeForKey(item, seen));
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    const sorted = Object.create(null) as Record<string, unknown>;
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalizeForKey((value as Record<string, unknown>)[key], seen);
    }
    return sorted;
  } finally {
    seen.delete(value);
  }
}

export function createRenderClient({ createWorker, ...overrides }: RenderClientOptions): RenderClient {
  const limits: RenderWorkerLimits = { ...RENDER_WORKER_LIMITS };
  for (const name of Object.keys(RENDER_WORKER_LIMITS) as (keyof RenderWorkerLimits)[]) {
    const value = overrides[name];
    if (value === undefined) continue;
    if (!Number.isSafeInteger(value) || value < 1 || (name.endsWith('Ms') && value > MAX_TIMER_MS)) {
      throw new RangeError(`${name} must be a positive whole number${name.endsWith('Ms') ? ' of milliseconds' : ''}`);
    }
    limits[name] = value;
  }
  const bounds = { maxSourceBytes: limits.maxSourceBytes, maxResultBytes: limits.maxResultBytes, maxMessages: limits.maxMessages };

  let worker: Worker | undefined;
  let ready = false;
  let nextId = 0;
  let pending: Pending | undefined;
  let cached: { key: string; markdown: string; result: RenderOutcome } | undefined;

  const stop = () => {
    worker?.terminate();
    worker = undefined;
    ready = false;
  };

  const finish = (result: RenderOutcome, terminate: boolean) => {
    const job = pending;
    pending = undefined;
    if (terminate) stop();
    if (!job) return;
    clearTimeout(job.timer);
    if (result.kind === 'ok') {
      try { cached = { key: job.key, markdown: job.markdown, result: structuredClone(result) }; }
      catch { cached = undefined; }
    }
    job.resolve(result);
  };

  const arm = (job: Pending, ms: number, kind: 'unavailable' | 'timeout') => {
    clearTimeout(job.timer);
    job.deadline = performance.now() + ms;
    job.timer = setTimeout(() => {
      if (pending === job) finish({ kind }, true);
    }, ms);
  };

  const post = (job: Pending) => {
    arm(job, limits.deadlineMs, 'timeout');
    try { worker!.postMessage(job.request); }
    catch { finish({ kind: 'unavailable' }, true); }
  };

  const start = () => {
    const current = worker = createWorker();
    current.onmessage = ({ data }: MessageEvent<RenderReply>) => {
      // Already queued messages from a terminated worker cannot alter another job.
      if (current !== worker || !pending) return;
      const job = pending;
      if (job.deadline !== undefined && performance.now() >= job.deadline) {
        finish({ kind: ready ? 'timeout' : 'unavailable' }, true);
      } else if (!data || typeof data !== 'object') {
        finish({ kind: 'unavailable' }, true);
      } else if ('kind' in data && data.kind === 'ready' && !ready) {
        ready = true;
        post(job);
      } else if (ready && 'id' in data && data.id === job.request.id) {
        if (data.kind === 'ok' && typeof data.payload?.html === 'string' && Array.isArray(data.payload.messages)) {
          finish({ kind: 'ok', payload: data.payload }, false);
        } else if (data.kind === 'source-size' || data.kind === 'result-size' || data.kind === 'render-error') {
          finish({ kind: data.kind }, data.kind === 'render-error');
        } else finish({ kind: 'unavailable' }, true);
      }
    };
    current.onerror = event => {
      event.preventDefault(); // A failure must not leak the document source to a console.
      if (current === worker) finish({ kind: 'unavailable' }, true);
    };
    current.onmessageerror = () => { if (current === worker) finish({ kind: 'unavailable' }, true); };
  };

  const cancel = () => { if (pending) finish({ kind: 'cancelled' }, true); };

  return {
    render(markdown, options = {}, mode) {
      if (typeof markdown !== 'string') return Promise.resolve({ kind: 'render-error' });
      const diagnosticsOnly = mode?.diagnosticsOnly === true;
      // Copy now: the caller may change its object while the Worker is still starting, and the
      // cache key must describe exactly what the Worker receives.
      let snapshot: RenderOptions, key: string;
      try {
        snapshot = structuredClone(options);
        key = `${diagnosticsOnly ? 'd:' : 'f:'}${JSON.stringify(canonicalizeForKey(snapshot))}`;
      }
      catch { cancel(); return Promise.resolve({ kind: 'unavailable' }); }
      if (pending && pending.key === key && pending.markdown === markdown) return pending.result;
      cancel();
      if (cached && cached.key === key && cached.markdown === markdown) return Promise.resolve(structuredClone(cached.result));
      cached = undefined;
      if (!sourceFits(markdown, limits.maxSourceBytes)) return Promise.resolve({ kind: 'source-size' });

      let resolve!: Pending['resolve'];
      const result = new Promise<RenderOutcome>(done => { resolve = done; });
      const job: Pending = pending = {
        key,
        markdown,
        request: { id: ++nextId, markdown, options: snapshot, bounds, ...(diagnosticsOnly ? { diagnosticsOnly: true as const } : {}) },
        result,
        resolve,
      };
      try {
        if (!worker) start();
        if (ready) post(job);
        else arm(job, limits.startupMs, 'unavailable');
      } catch {
        finish({ kind: 'unavailable' }, true);
      }
      return result;
    },
    cancel,
    close() {
      cancel();
      stop();
      cached = undefined;
    },
  };
}
