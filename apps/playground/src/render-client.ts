import { RENDER_DEADLINE_MS, WORKER_STARTUP_MS, sourceFits, type RenderOutcome, type RenderRequest, type RenderReply } from './render-protocol';

type Request = Omit<RenderRequest, 'id'>;
type Pending = {
  request: RenderRequest;
  resolve: (value: RenderOutcome) => void;
  result: Promise<RenderOutcome>;
  timer?: ReturnType<typeof setTimeout>;
  deadline?: number;
};
const equal = (a: Request, b: Request) => a.text === b.text && a.locale === b.locale && a.colorCode === b.colorCode;

/**
 * One host-owned worker/job per Playground. Reuse one completed result for the same
 * source/options, join the same pending job, and terminate a superseded job. The
 * independently scheduled deadline is not a race on the renderer's own thread.
 */
export class RenderClient {
  private worker: Worker | undefined;
  private ready = false;
  private nextId = 0;
  private pending: Pending | undefined;
  private cached: { request: Request; result: Extract<RenderOutcome, { kind: 'ok' }> } | undefined;

  constructor(private readonly createWorker = () => new Worker(new URL('./render-worker.ts', import.meta.url), { type: 'module' })) {}

  render(request: Request): Promise<RenderOutcome> {
    if (this.pending && equal(this.pending.request, request)) return this.pending.result;
    if (this.pending) this.cancel();
    if (this.cached && equal(this.cached.request, request)) return Promise.resolve(this.cached.result);
    this.cached = undefined;
    if (!sourceFits(request.text)) return Promise.resolve({ kind: 'source-size' });

    let resolve!: Pending['resolve'];
    const result = new Promise<RenderOutcome>(done => { resolve = done; });
    const job = this.pending = { request: { ...request, id: ++this.nextId }, result, resolve };
    try {
      if (!this.worker) {
        const worker = this.worker = this.createWorker();
        worker.onmessage = ({ data }: MessageEvent<RenderReply>) => {
          // Already queued messages from a terminated worker cannot alter another job.
          if (worker !== this.worker || !this.pending) return;
          const current = this.pending;
          if (current.deadline !== undefined && performance.now() >= current.deadline) {
            this.finish({ kind: this.ready ? 'timeout' : 'unavailable' }, true);
          } else if (!data || typeof data !== 'object') {
            this.finish({ kind: 'unavailable' }, true);
          } else if (data.kind === 'ready' && !this.ready) {
            this.ready = true;
            this.post(current);
          } else if (this.ready && data && 'id' in data && data.id === current.request.id) {
            if (data.kind === 'ok' && typeof data.payload?.html === 'string' && Array.isArray(data.payload.messages)) {
              this.finish({ kind: 'ok', payload: data.payload }, false);
            } else if (data.kind === 'source-size' || data.kind === 'result-size' || data.kind === 'render-error') {
              this.finish({ kind: data.kind }, data.kind === 'render-error');
            } else this.finish({ kind: 'unavailable' }, true);
          }
        };
        worker.onerror = event => {
          event.preventDefault(); // A failure must not leak the document source to a console.
          if (worker === this.worker) this.finish({ kind: 'unavailable' }, true);
        };
        worker.onmessageerror = () => { if (worker === this.worker) this.finish({ kind: 'unavailable' }, true); };
      }
      if (this.ready) this.post(job);
      else this.arm(job, WORKER_STARTUP_MS, 'unavailable');
    } catch {
      this.finish({ kind: 'unavailable' }, true);
    }
    return result;
  }

  private post(job: Pending): void {
    this.arm(job, RENDER_DEADLINE_MS, 'timeout');
    try { this.worker!.postMessage(job.request); }
    catch { this.finish({ kind: 'unavailable' }, true); }
  }

  private arm(job: Pending, ms: number, kind: 'unavailable' | 'timeout'): void {
    clearTimeout(job.timer);
    job.deadline = performance.now() + ms;
    job.timer = setTimeout(() => {
      if (this.pending === job) this.finish({ kind }, true);
    }, ms);
  }

  private finish(result: RenderOutcome, terminate: boolean): void {
    const job = this.pending;
    this.pending = undefined;
    if (terminate) {
      this.worker?.terminate();
      this.worker = undefined;
      this.ready = false;
    }
    if (!job) return;
    clearTimeout(job.timer);
    if (result.kind === 'ok') this.cached = { request: job.request, result };
    job.resolve(result);
  }

  cancel(): void {
    if (this.pending) this.finish({ kind: 'cancelled' }, true);
  }
}
