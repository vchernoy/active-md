// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startWorker } from '../src/highlight-exchange.js';
import { FakeWorker, useFakeClock } from './highlight-fakes.js';

beforeEach(() => { useFakeClock(); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

function asked({ ms = 100 } = {}) {
  const worker = new FakeWorker();
  const added = vi.spyOn(worker, 'addEventListener'), removed = vi.spyOn(worker, 'removeEventListener');
  const controller = new AbortController();
  const service = startWorker(() => worker.asWorker());
  const reply = service.ask({ id: 1, source: 'x' }, performance.now() + ms, controller.signal);
  return { worker, controller, service, reply, listening: () => added.mock.calls.length - removed.mock.calls.length };
}

it('resolves to the reply with the same id, unchecked, and stops listening', async () => {
  const { worker, reply, listening } = asked();
  expect(worker.sent).toEqual([{ id: 1, source: 'x' }]);
  worker.reply(null);
  worker.reply('text');
  worker.reply({ id: 2, segments: [] });
  expect(listening()).toBe(3);
  worker.reply({ id: 1, segments: 'nonsense', extra: true });
  worker.reply({ id: 1, segments: 'again' });
  await expect(reply).resolves.toEqual({ segments: 'nonsense', ready: undefined });
  expect(listening()).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  expect(worker.ended).toBe(0);
});

it.each(['error', 'messageerror'])('resolves to nothing after %s', async type => {
  const { worker, reply, listening } = asked();
  worker.dispatchEvent(new Event(type));
  await expect(reply).resolves.toBeUndefined();
  expect(listening()).toBe(0);
});

it('resolves to nothing at the deadline, on an abort, and for a reply that comes after the deadline but before the timer', async () => {
  const late = asked();
  await vi.advanceTimersByTimeAsync(100);
  await expect(late.reply).resolves.toBeUndefined();

  const aborted = asked();
  aborted.controller.abort();
  await expect(aborted.reply).resolves.toBeUndefined();
  expect(aborted.listening()).toBe(0);

  const now = vi.spyOn(performance, 'now');
  const blocked = asked();
  now.mockReturnValue(1e9); // the page was busy, so the timer had no chance yet
  blocked.worker.reply({ id: 1, segments: [] });
  await expect(blocked.reply).resolves.toBeUndefined();
});

it('sends nothing after an abort or the deadline', async () => {
  const worker = new FakeWorker();
  const service = startWorker(() => worker.asWorker());
  await expect(service.ask({ id: 1, source: 'x' }, performance.now() + 100, AbortSignal.abort())).resolves.toBeUndefined();
  await expect(service.ask({ id: 1, source: 'x' }, performance.now(), new AbortController().signal)).resolves.toBeUndefined();
  expect(worker.sent).toEqual([]);
});

it('resolves to nothing if the message cannot be sent', async () => {
  const worker = new FakeWorker();
  worker.postMessage = () => { throw new Error('not cloneable'); };
  const service = startWorker(() => worker.asWorker());
  await expect(service.ask({ id: 1, source: 'x' }, performance.now() + 100, new AbortController().signal)).resolves.toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
});

it('ends the worker once, also if that fails, and lets the factory fail', () => {
  const worker = new FakeWorker();
  worker.terminate = vi.fn(() => { throw new Error('gone'); });
  const service = startWorker(() => worker.asWorker());
  service.end();
  service.end();
  expect(worker.terminate).toHaveBeenCalledTimes(1);
  expect(() => startWorker(() => { throw new Error('policy'); })).toThrow('policy');
});
