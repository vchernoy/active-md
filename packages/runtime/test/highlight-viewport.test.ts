// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { VIEWPORT_HIGHLIGHT_LIMITS as VIEWPORT } from '@vchernoy/remark-active/highlight';
import type { CodeBlock } from '../src/highlight-blocks.js';
import { highlightViewport } from '../src/highlight-viewport.js';
import { codeBlocks, FakeWorker, isColored, useFakeClock } from './highlight-fakes.js';

class FakeObserver {
  static latest: FakeObserver;
  watched = new Set<Element>();
  disconnected = 0;
  constructor(private callback: IntersectionObserverCallback, readonly options?: IntersectionObserverInit) { FakeObserver.latest = this; }
  observe(code: Element) { this.watched.add(code); }
  unobserve(code: Element) { this.watched.delete(code); }
  disconnect() { this.disconnected++; }
  move(block: CodeBlock, isIntersecting: boolean) {
    this.callback([{ target: block.code, isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
}

let visibility: DocumentVisibilityState;
beforeEach(() => {
  useFakeClock();
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); document.body.replaceChildren(); });

function pass(Observer: unknown = FakeObserver) {
  const blocks = codeBlocks('a\n', 'b\n') as [CodeBlock, CodeBlock];
  const workers: FakeWorker[] = [];
  const controller = new AbortController();
  const added = vi.spyOn(document, 'addEventListener'), removed = vi.spyOn(document, 'removeEventListener');
  const done = vi.fn();
  const promise = highlightViewport(blocks, () => { const worker = new FakeWorker(); workers.push(worker); return worker.asWorker(); },
    controller.signal, Observer as typeof IntersectionObserver);
  void promise.then(done, () => {});
  return { blocks, workers, controller, promise, done, listening: () => added.mock.calls.length - removed.mock.calls.length };
}
const show = (hidden: boolean) => { visibility = hidden ? 'hidden' : 'visible'; document.dispatchEvent(new Event('visibilitychange')); };
const quiet = () => vi.advanceTimersByTimeAsync(VIEWPORT.delayMs);
const answers = async (worker: FakeWorker) => { worker.answer(); await vi.advanceTimersByTimeAsync(0); };

it('colors what comes near the viewport, and ends by itself after the last block', async () => {
  const { blocks: [a, b], workers, done, listening } = pass();
  const observer = FakeObserver.latest;
  expect(observer.options).toEqual({ rootMargin: '150px 0px' });
  expect([...observer.watched]).toEqual([a.code, b.code]);
  observer.move(b, true);
  await quiet();
  await answers(workers[0]!);
  expect(observer.watched.has(b.code)).toBe(true);
  await answers(workers[0]!);
  expect([isColored(a), isColored(b)]).toEqual([false, true]);
  expect([...observer.watched]).toEqual([a.code]);
  expect(done).not.toHaveBeenCalled();
  observer.move(a, true);
  await quiet();
  await answers(workers[1]!);
  await answers(workers[1]!);
  expect(isColored(a)).toBe(true);
  expect(done).toHaveBeenCalledTimes(1);
  expect(observer.disconnected).toBe(1);
  expect(listening()).toBe(0);
  expect(workers.map(worker => worker.ended)).toEqual([1, 1]);
});

it('stops in a hidden tab and goes on when it is visible again, without the block that was being colored', async () => {
  const { blocks: [a, b], workers, done } = pass();
  FakeObserver.latest.move(a, true);
  FakeObserver.latest.move(b, true);
  await quiet();
  await answers(workers[0]!);
  show(true);
  expect(workers[0]!.ended).toBe(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(workers).toHaveLength(1);
  show(false);
  await quiet();
  await answers(workers[1]!);
  expect(workers[1]!.sources()).toEqual(['b\n']);
  await answers(workers[1]!);
  expect([isColored(a), isColored(b)]).toEqual([false, true]);
  expect(done).toHaveBeenCalledTimes(1);
});

it('ends the worker when its block leaves the viewport', async () => {
  const { blocks: [a, b], workers } = pass();
  FakeObserver.latest.move(a, true);
  await quiet();
  FakeObserver.latest.move(b, false);
  expect(workers[0]!.ended).toBe(0);
  FakeObserver.latest.move(a, false);
  expect(workers[0]!.ended).toBe(1);
});

it('ends everything once on an abort, and hears nothing afterwards', async () => {
  const { blocks: [a, b], workers, controller, promise, listening } = pass();
  const observer = FakeObserver.latest;
  observer.move(a, true);
  await quiet();
  controller.abort();
  expect(workers[0]!.ended).toBe(1);
  await promise;
  observer.move(b, true); // an entry that was already on its way
  show(false);
  await vi.advanceTimersByTimeAsync(1000);
  expect(workers).toHaveLength(1);
  expect(workers[0]!.ended).toBe(1);
  expect(observer.disconnected).toBe(1);
  expect(listening()).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

it('ends after a worker that fails, and when the blocks that are left have changed', async () => {
  const failed = pass();
  FakeObserver.latest.move(failed.blocks[0], true);
  await quiet();
  failed.workers[0]!.dispatchEvent(new Event('error'));
  await failed.promise;
  expect(failed.workers[0]!.ended).toBe(1);
  expect(FakeObserver.latest.disconnected).toBe(1);

  const changed = pass();
  for (const block of changed.blocks) { block.code.textContent = 'changed\n'; FakeObserver.latest.move(block, true); }
  await changed.promise;
  expect(changed.workers).toHaveLength(0);
  expect(FakeObserver.latest.disconnected).toBe(1);
});

it('ends when a block cannot be observed; a browser without a usable observer starts nothing', async () => {
  class Refuses extends FakeObserver { override observe() { throw new Error('observe'); } }
  const refused = pass(Refuses);
  await refused.promise;
  expect(FakeObserver.latest.disconnected).toBe(1);
  expect(refused.listening()).toBe(0);

  const broken = pass(class { constructor() { throw new Error('observer'); } });
  await expect(broken.promise).rejects.toThrow('observer');
  expect(document.addEventListener).toHaveBeenCalledTimes(1); // by the first pass
});

it('ends at once if the signal was aborted before', async () => {
  const blocks = codeBlocks('a\n');
  await highlightViewport(blocks, () => { throw new Error('unexpected worker'); }, AbortSignal.abort(), FakeObserver as unknown as typeof IntersectionObserver);
  expect(FakeObserver.latest.watched.size).toBe(0);
  expect(FakeObserver.latest.disconnected).toBe(1);
});
