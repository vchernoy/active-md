// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CODE_HIGHLIGHT_LIMITS as LIMITS } from '@vchernoy/remark-active/highlight';
import { highlightEagerly } from '../src/highlight-eager.js';
import { codeBlocks, FakeWorker, isColored, useFakeClock } from './highlight-fakes.js';

beforeEach(() => { useFakeClock(); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const turn = () => Promise.resolve();

it('asks for every block without asking if the worker is ready, and goes on after a reply that is no good', async () => {
  const blocks = codeBlocks('a\n', 'b\n', 'c\n');
  const worker = new FakeWorker();
  const pass = highlightEagerly(blocks, () => worker.asWorker(), new AbortController().signal);
  worker.answer(); await turn();
  worker.reply({ id: 2, segments: 'nonsense' }); await turn();
  worker.answer();
  await pass;
  expect(worker.sent).toEqual([{ id: 1, source: 'a\n' }, { id: 2, source: 'b\n' }, { id: 3, source: 'c\n' }]);
  expect(blocks.map(isColored)).toEqual([true, false, true]);
  expect(worker.ended).toBe(1);
});

it('ends after the first block without a reply', async () => {
  const worker = new FakeWorker();
  const pass = highlightEagerly(codeBlocks('a\n', 'b\n'), () => worker.asWorker(), new AbortController().signal);
  await vi.advanceTimersByTimeAsync(LIMITS.perBlockMs);
  await pass;
  expect(worker.sources()).toEqual(['a\n']);
  expect(worker.ended).toBe(1);
});

it.each<[string, (controller: AbortController) => void]>([
  ['the time is over', () => { vi.advanceTimersByTime(LIMITS.documentMs); }],
  ['the signal aborted', controller => { controller.abort(); }],
])('does not use a reply if %s before it is looked at', async (_, happen) => {
  const blocks = codeBlocks('a\n', 'b\n');
  const worker = new FakeWorker(), controller = new AbortController();
  const pass = highlightEagerly(blocks, () => worker.asWorker(), controller.signal);
  worker.answer();
  happen(controller);
  await pass;
  expect(blocks.map(isColored)).toEqual([false, false]);
  expect(worker.sources()).toEqual(['a\n']);
  expect(worker.ended).toBe(1);
});

it('ends the worker at once on an abort, also if that comes while the worker is being made', async () => {
  const blocks = codeBlocks('a\n');
  const running = new FakeWorker(), controller = new AbortController();
  const pass = highlightEagerly(blocks, () => running.asWorker(), controller.signal);
  controller.abort();
  expect(running.ended).toBe(1);
  running.answer();
  await pass;
  expect(running.ended).toBe(1);

  const unused = new FakeWorker(), early = new AbortController();
  await highlightEagerly(blocks, () => { early.abort(); return unused.asWorker(); }, early.signal);
  expect(unused.sent).toEqual([]);
  expect(unused.ended).toBe(1);
  expect(blocks.map(isColored)).toEqual([false]);
});

it('fails if the worker cannot be made', async () => {
  const pass = highlightEagerly(codeBlocks('a\n'), () => { throw new Error('policy'); }, new AbortController().signal);
  await expect(pass).rejects.toThrow('policy');
});
