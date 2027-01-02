import { EventEmitter } from 'node:events';
import type { Worker } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerJob } from '../src/evaluate.js';
import { runInWorker } from '../src/run-worker.js';

/** A worker that the test speaks for. */
class FakeWorker extends EventEmitter {
  jobs: unknown[] = [];
  stops = 0;
  constructor(private readonly stop: () => Promise<number> = async () => 1) { super(); }
  postMessage(job: unknown) { this.jobs.push(job); }
  terminate() { this.stops++; return this.stop(); }
}
const JOB: WorkerJob = { kind: 'standard', source: 'x' };
const ANSWER = { kind: 'standard', result: { messages: [] } } as const;
const begin = (timeoutMs: number, worker = new FakeWorker()) => ({ worker, outcome: runInWorker(JOB, timeoutMs, () => worker as unknown as Worker) });
/** What the promise gives by now, if anything. */
const settled = (outcome: Promise<unknown>) => Promise.race([outcome, Promise.resolve('waiting')]);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('a worker that answers', () => {
  it('gets the job when it is ready, and is stopped after its answer', async () => {
    const { worker, outcome } = begin(100);
    expect(worker.jobs).toEqual([]);
    worker.emit('message', { kind: 'ready' });
    expect(worker.jobs).toEqual([JOB]);
    worker.emit('message', ANSWER);
    expect(await outcome).toEqual({ kind: 'reply', reply: ANSWER });
    expect(worker.stops).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is asked once, whatever it does later', async () => {
    const { worker, outcome } = begin(100);
    worker.emit('message', { kind: 'ready' });
    worker.emit('message', ANSWER);
    worker.emit('message', { kind: 'ready' });
    worker.emit('error', new Error('late'));
    worker.emit('exit', 1);
    expect(await outcome).toEqual({ kind: 'reply', reply: ANSWER });
    expect(worker.jobs).toHaveLength(1);
    expect(worker.stops).toBe(1);
  });
});

describe('the deadline', () => {
  it('counts from the moment the worker is ready', async () => {
    const { worker, outcome } = begin(100);
    vi.advanceTimersByTime(5000);
    worker.emit('message', { kind: 'ready' });
    vi.advanceTimersByTime(99);
    expect(await settled(outcome)).toBe('waiting');
    vi.advanceTimersByTime(1);
    expect(await outcome).toEqual({ kind: 'timeout' });
    expect(worker.stops).toBe(1);
  });

  it('gives a worker ten seconds to start, or the whole deadline if that is longer', async () => {
    for (const [timeoutMs, patience] of [[100, 10_000], [20_000, 20_000]] as const) {
      const { worker, outcome } = begin(timeoutMs);
      vi.advanceTimersByTime(patience - 1);
      expect(await settled(outcome)).toBe('waiting');
      vi.advanceTimersByTime(1);
      expect(await outcome).toEqual({ kind: 'error' });
      expect(worker.stops).toBe(1);
    }
  });
});

describe('a worker that fails', () => {
  const ERROR = { kind: 'error' };

  it('is an error when it cannot be made', async () => {
    expect(await runInWorker(JOB, 100, () => { throw new Error('no threads'); })).toEqual(ERROR);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is an error when it breaks or ends, which needs no stop', async () => {
    const broken = begin(100);
    broken.worker.emit('error', new Error('out of memory'));
    expect(await broken.outcome).toEqual(ERROR);
    expect(broken.worker.stops).toBe(1);
    const ended = begin(100);
    ended.worker.emit('message', { kind: 'ready' });
    ended.worker.emit('exit', 0);
    expect(await ended.outcome).toEqual(ERROR);
    expect(ended.worker.stops).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is an error when it answers before it is ready, or is ready twice', async () => {
    const early = begin(100);
    early.worker.emit('message', ANSWER);
    expect(await early.outcome).toEqual(ERROR);
    expect(early.worker.jobs).toEqual([]);
    const twice = begin(100);
    twice.worker.emit('message', { kind: 'ready' });
    twice.worker.emit('message', { kind: 'ready' });
    expect(await twice.outcome).toEqual(ERROR);
    expect(twice.worker.jobs).toHaveLength(1);
  });

  it('may already be gone when it is stopped', async () => {
    const { worker, outcome } = begin(100, new FakeWorker(async () => { throw new Error('gone'); }));
    worker.emit('message', { kind: 'ready' });
    worker.emit('message', ANSWER);
    expect(await outcome).toEqual({ kind: 'reply', reply: ANSWER });
  });
});
