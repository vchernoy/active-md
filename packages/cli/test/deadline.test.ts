import { beforeEach, expect, it, vi } from 'vitest';
import { checkExplicit, checkStandard } from '../src/deadline.js';
import { runInWorker, type WorkerOutcome } from '../src/run-worker.js';
import type { Scenario } from '../src/scenarios.js';

vi.mock('../src/run-worker.js', () => ({ runInWorker: vi.fn() }));
const answer = (outcome: WorkerOutcome) => vi.mocked(runInWorker).mockResolvedValue(outcome);
beforeEach(() => { vi.mocked(runInWorker).mockReset(); });

const message = { severity: 'warning' as const, message: 'from the worker' };
const scenarios: Scenario[] = [{ name: 'one', set: {}, expect: { y: 2 }, tolerance: 0 }];
const inputs = { source: '```calc\ny = 2\n```', entries: undefined, scenarios, strict: true };
const LATE = { severity: 'error', message: 'Check timed out after 70 ms.' };
const UNUSABLE = { error: 'Cannot render Markdown input.' };

it('checks in this thread without a deadline', async () => {
  expect(await checkStandard(':value[q]', undefined)).toEqual({ messages: [{ severity: 'error', message: 'unknown name "q"', line: 1, column: 1 }] });
  expect(await checkExplicit(inputs, undefined)).toEqual({ messages: [], results: [{ name: 'one', status: 'passed', problems: [] }] });
  expect(runInWorker).not.toHaveBeenCalled();
});

it('gives the worker everything that the check needs, and its answer back', async () => {
  answer({ kind: 'reply', reply: { kind: 'standard', result: { messages: [message] } } });
  expect(await checkStandard('text', 70)).toEqual({ messages: [message] });
  expect(runInWorker).toHaveBeenLastCalledWith({ kind: 'standard', source: 'text' }, 70);
  answer({ kind: 'reply', reply: { kind: 'explicit', result: { messages: [message], results: [] } } });
  expect(await checkExplicit(inputs, 70)).toEqual({ messages: [message], results: [] });
  expect(runInWorker).toHaveBeenLastCalledWith({ kind: 'explicit', ...inputs }, 70);
});

it('reports a check that was stopped as an error of the document, with its scenarios skipped', async () => {
  answer({ kind: 'timeout' });
  expect(await checkStandard('text', 70)).toEqual({ messages: [LATE] });
  expect(await checkExplicit(inputs, 70)).toEqual({ messages: [LATE], results: [{ name: 'one', status: 'skipped', problems: [] }] });
  expect(await checkExplicit({ ...inputs, scenarios: undefined }, 70)).toEqual({ messages: [LATE] });
});

it('has no result when the worker fails or answers another question', async () => {
  const none: WorkerOutcome = { kind: 'error' };
  const reply = (kind: 'standard' | 'explicit'): WorkerOutcome => ({ kind: 'reply', reply: { kind, result: { messages: [] } } });
  for (const outcome of [none, reply('explicit')]) {
    answer(outcome);
    expect(await checkStandard('text', 70)).toEqual(UNUSABLE);
  }
  for (const outcome of [none, reply('standard')]) {
    answer(outcome);
    expect(await checkExplicit(inputs, 70)).toEqual(UNUSABLE);
  }
});
