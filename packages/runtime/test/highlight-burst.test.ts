// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CODE_HIGHLIGHT_LIMITS as LIMITS, VIEWPORT_HIGHLIGHT_LIMITS as VIEWPORT } from '@vchernoy/remark-active/highlight';
import { createHighlightBudget } from '../src/highlight-budget.js';
import { createBurst } from '../src/highlight-burst.js';
import { codeBlocks, FakeWorker, isColored, selectCode, useFakeClock } from './highlight-fakes.js';

beforeEach(() => { useFakeClock(); });
afterEach(() => { vi.useRealTimers(); document.getSelection()!.removeAllRanges(); document.body.replaceChildren(); });

const turn = () => Promise.resolve();

/** A burst that colors the blocks in order. */
function started(sources: string[], { createWorker, budget = createHighlightBudget() }: { createWorker?: (worker: FakeWorker) => Worker; budget?: ReturnType<typeof createHighlightBudget> } = {}) {
  const made = codeBlocks(...sources);
  const queue = [...made];
  const worker = new FakeWorker();
  const tab = { hidden: false };
  const blocks = { next: vi.fn(() => queue[0]), take: vi.fn(() => { queue.shift(); }), release: vi.fn() };
  const ended = vi.fn();
  const burst = createBurst({
    createWorker: () => createWorker ? createWorker(worker) : worker.asWorker(),
    blocks, budget, hidden: () => tab.hidden,
  });
  const run = () => { void burst.run(made[0]!, ended); };
  return { made, worker, tab, blocks, budget, burst, ended, run };
}

it('asks for no block before the worker is ready, then for one after another', async () => {
  const { made, worker, blocks, ended, run } = started(['a\n', 'b\n']);
  run();
  expect(worker.sent).toEqual([{ id: 0, ready: true }]);
  expect(blocks.next).not.toHaveBeenCalled();
  worker.answer(); await turn();
  expect(worker.sent.slice(1)).toEqual([{ id: 1, source: 'a\n' }]);
  expect(blocks.take).toHaveBeenCalledWith(made[0]);
  expect(blocks.release).not.toHaveBeenCalled();
  worker.answer(); await turn();
  expect(blocks.release).toHaveBeenCalledWith(made[0]);
  expect(worker.sent.slice(2)).toEqual([{ id: 2, source: 'b\n' }]);
  expect(ended).not.toHaveBeenCalled();
  worker.answer(); await turn();
  expect(made.map(isColored)).toEqual([true, true]);
  expect(ended.mock.calls).toEqual([['more']]);
  expect(worker.ended).toBe(1);
});

it('sends at most 8 blocks, and no more bytes than a burst may', async () => {
  const many = started(Array.from({ length: LIMITS.blocks + 2 }, (_, i) => `x = ${i}\n`));
  many.run();
  for (let i = 0; i < LIMITS.blocks + 3; i++) { many.worker.answer(); await turn(); }
  expect(many.worker.sources()).toHaveLength(LIMITS.blocks);
  expect(many.ended.mock.calls).toEqual([['more']]);

  const large = Array.from({ length: 10 }, () => 'x'.repeat(190)).join('\n') + '\n';
  const heavy = started(Array.from({ length: 6 }, () => large));
  heavy.run();
  for (let i = 0; i < 7; i++) { heavy.worker.answer(); await turn(); }
  expect(heavy.worker.sources()).toHaveLength(4);
  expect(heavy.blocks.take).toHaveBeenCalledTimes(4);
  expect(heavy.ended.mock.calls).toEqual([['more']]);
});

it('sends exactly as many bytes as a burst may', async () => {
  const block = `${'x'.repeat(191)}\n`.repeat(10) + 'x'.repeat(127) + '\n';
  const { worker, run } = started(Array.from({ length: 5 }, () => block));
  run();
  for (let i = 0; i < 6; i++) { worker.answer(); await turn(); }
  expect(worker.sources().join('')).toHaveLength(LIMITS.aggregate);
});

it.each([
  ['says no', { id: 0, ready: false, segments: null }],
  ['sends colors too', { id: 0, ready: true, segments: [] }],
  ['sends nothing about it', { id: 0 }],
])('gives up on a worker that %s when asked if it is ready', async (_, reply) => {
  const { worker, ended, run } = started(['a\n']);
  run();
  worker.reply(reply); await turn();
  expect(worker.sources()).toEqual([]);
  expect(ended.mock.calls).toEqual([['over']]);
});

it('gives up on a worker that is not ready in time, does not answer, or fails', async () => {
  const cold = started(['a\n']);
  cold.run();
  await vi.advanceTimersByTimeAsync(VIEWPORT.readyMs - 1);
  expect(cold.ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(cold.ended.mock.calls).toEqual([['over']]);
  expect(cold.worker.ended).toBe(1);

  const stuck = started(['a\n', 'b\n']);
  stuck.run();
  stuck.worker.answer();
  await vi.advanceTimersByTimeAsync(LIMITS.perBlockMs - 1);
  expect(stuck.ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(stuck.ended.mock.calls).toEqual([['over']]);
  expect(stuck.worker.ended).toBe(1);
  expect(stuck.blocks.release).toHaveBeenCalledWith(stuck.made[0]);
  expect(stuck.worker.sources()).toEqual(['a\n']);

  const broken = started(['a\n']);
  broken.run();
  broken.worker.dispatchEvent(new Event('error')); await turn();
  expect(broken.ended.mock.calls).toEqual([['over']]);
});

it('ends a worker that still loads when the document has no more time', async () => {
  const { ended, worker, run } = started(['a\n'], { budget: { ...createHighlightBudget(), startBurst: () => 100 } });
  run();
  await vi.advanceTimersByTimeAsync(99);
  expect(ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(ended.mock.calls).toEqual([['over']]);
  expect(worker.ended).toBe(1);
});

it('gives up when its whole time is over, although every reply came in time', async () => {
  const { worker, made, ended, run } = started(Array.from({ length: 6 }, (_, i) => `x = ${i}\n`));
  run();
  worker.answer();
  for (let i = 0; i < 3; i++) { await vi.advanceTimersByTimeAsync(300); worker.answer(); await turn(); }
  await vi.advanceTimersByTimeAsync(299);
  expect(ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(ended.mock.calls).toEqual([['over']]);
  expect(made.map(isColored)).toEqual([true, true, true, false, false, false]);
});

it('gives up when the time is over by the moment that it looks at a reply or for a block', async () => {
  const late = async (sent: number) => {
    const { worker, tab, made, ended, run } = started(['a\n', 'b\n']);
    run();
    for (let i = 0; i < sent; i++) { worker.answer(); await turn(); }
    worker.answer();
    vi.advanceTimersByTime(LIMITS.documentMs); // the page was busy between the reply and the next step
    tab.hidden = true;
    await turn();
    return { ended: ended.mock.calls, colored: made.filter(isColored).length };
  };
  expect(await late(0)).toEqual({ ended: [['over']], colored: 0 });
  expect(await late(1)).toEqual({ ended: [['over']], colored: 0 });
});

it('gives up before the next block when coloring took the rest of its time', async () => {
  const { worker, made, blocks, ended, run } = started(['a\n', 'b\n']);
  const selection = vi.spyOn(document, 'getSelection').mockImplementation(() => { vi.advanceTimersByTime(LIMITS.documentMs); return null; });
  run();
  worker.answer(); await turn();
  worker.answer(); await turn();
  selection.mockRestore();
  expect(made.map(isColored)).toEqual([true, false]);
  expect(blocks.next).toHaveBeenCalledTimes(1);
  expect(ended.mock.calls).toEqual([['over']]);
});

it('leaves a block plain and goes on after a bad reply, a changed text or a selection', async () => {
  const { worker, made, budget, ended, run } = started(['a\n', 'b\n', 'c\n', 'd\n']);
  const spendNodes = vi.spyOn(budget, 'spendNodes');
  run();
  worker.answer(); await turn();
  worker.reply({ id: 1, segments: [['script', 'a\n']] }); await turn();
  made[1]!.text.nodeValue = 'changed\n';
  worker.answer(); await turn();
  selectCode(made[2]!);
  worker.answer(); await turn();
  worker.answer(); await turn();
  expect(made.map(isColored)).toEqual([false, false, false, true]);
  expect(spendNodes.mock.calls).toEqual([[2]]);
  expect(ended.mock.calls).toEqual([['more']]);
});

it('ends the worker at once when the block that it works for leaves the viewport, and ignores the reply', async () => {
  const { worker, made, burst, blocks, ended, run } = started(['a\n', 'b\n']);
  run();
  burst.left(made[1]!.code);
  expect(worker.ended).toBe(0);
  worker.answer(); await turn();
  burst.left(made[1]!.code);
  expect(worker.ended).toBe(0);
  burst.left(made[0]!.code);
  expect(worker.ended).toBe(1);
  worker.answer(); await turn();
  expect(made.map(isColored)).toEqual([false, false]);
  expect(worker.sources()).toEqual(['a\n']);
  expect(blocks.release).toHaveBeenCalledWith(made[0]);
  expect(ended.mock.calls).toEqual([['more']]);
});

it('ends a worker that still loads when the block that it was started for leaves', async () => {
  const { worker, made, burst, ended, run } = started(['a\n']);
  run();
  burst.left(made[0]!.code);
  expect(worker.ended).toBe(1);
  worker.answer(); await turn();
  expect(worker.sources()).toEqual([]);
  expect(ended.mock.calls).toEqual([['more']]);
});

it('neither colors nor sends once the tab is hidden, also if nobody told it to stop', async () => {
  const loading = started(['a\n']);
  loading.run();
  loading.tab.hidden = true;
  loading.worker.answer(); await turn();
  expect(loading.worker.sources()).toEqual([]);
  expect(loading.ended.mock.calls).toEqual([['more']]);

  const coloring = started(['a\n', 'b\n']);
  coloring.run();
  coloring.worker.answer(); await turn();
  coloring.tab.hidden = true;
  coloring.worker.answer(); await turn();
  expect(coloring.made.map(isColored)).toEqual([false, false]);
  expect(coloring.worker.sources()).toEqual(['a\n']);
  expect(coloring.ended.mock.calls).toEqual([['more']]);
});

it('gives up when the page has no room for the nodes', async () => {
  const budget = createHighlightBudget();
  budget.spendNodes(VIEWPORT.domNodes - 1);
  const { worker, made, ended, run } = started(['a\n', 'b\n'], { budget });
  run();
  worker.answer(); await turn();
  worker.answer(); await turn();
  expect(made.map(isColored)).toEqual([false, false]);
  expect(ended.mock.calls).toEqual([['over']]);
});

it('stops when the work of the document is spent, and charges its time', async () => {
  const budget = createHighlightBudget();
  for (let i = 1; i < VIEWPORT.attempts; i++) budget.spendAttempt(1);
  const endBurst = vi.spyOn(budget, 'endBurst');
  const { worker, made, ended, run } = started(['a\n', 'b\n'], { budget });
  run();
  await vi.advanceTimersByTimeAsync(200);
  worker.answer(); await turn();
  worker.answer(); await turn();
  expect(made.map(isColored)).toEqual([true, false]);
  expect(endBurst.mock.calls).toEqual([[200]]);
  expect(ended.mock.calls).toEqual([['more']]);
});

it('gives up when the worker cannot be made', () => {
  const { ended, run } = started(['a\n'], { createWorker: () => { throw new Error('policy'); } });
  run();
  expect(ended.mock.calls).toEqual([['over']]);
});

it('sends nothing to a worker whose factory made the burst stop, but ends it', async () => {
  const { worker, burst, ended, run } = started(['a\n'], { createWorker: made => { burst.stop(); return made.asWorker(); } });
  run(); await turn();
  expect(worker.sent).toEqual([]);
  expect(worker.ended).toBe(1);
  expect(ended.mock.calls).toEqual([['more']]);
});
