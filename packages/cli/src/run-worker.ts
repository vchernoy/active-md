import { Worker } from 'node:worker_threads';
import type { WorkerJob, WorkerReply } from './evaluate.js';

const WORKER_URL = new URL(import.meta.url.endsWith('.ts') ? '../dist/worker.js' : './worker.js', import.meta.url);
const STARTUP_TIMEOUT_MS = 10_000;

/** `error`: the worker didn't start, stopped by itself or answered out of turn. */
export type WorkerOutcome =
  | { kind: 'reply'; reply: Exclude<WorkerReply, { kind: 'ready' }> }
  | { kind: 'timeout' }
  | { kind: 'error' };

/** Run one bounded job in a dedicated worker thread, separating cold startup from the check deadline. */
export function runInWorker(job: WorkerJob, timeoutMs: number, start: () => Worker = () => new Worker(WORKER_URL)): Promise<WorkerOutcome> {
  return new Promise(resolve => {
    let settled = false;
    let started = false;
    let worker: Worker;
    try {
      worker = start();
    } catch {
      resolve({ kind: 'error' });
      return;
    }
    const finish = (outcome: WorkerOutcome, stop: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (stop) void worker.terminate().catch(() => { /* already exiting */ });
      resolve(outcome);
    };
    let timer = setTimeout(() => finish({ kind: 'error' }, true), Math.max(timeoutMs, STARTUP_TIMEOUT_MS));
    worker.on('message', (reply: WorkerReply) => {
      if (settled) return;
      if (reply.kind === 'ready' && !started) {
        started = true;
        clearTimeout(timer);
        timer = setTimeout(() => finish({ kind: 'timeout' }, true), timeoutMs);
        worker.postMessage(job);
        return;
      }
      if (reply.kind !== 'ready' && started) finish({ kind: 'reply', reply }, true);
      else finish({ kind: 'error' }, true);
    });
    worker.once('error', () => finish({ kind: 'error' }, true));
    worker.once('exit', () => finish({ kind: 'error' }, false));
  });
}
