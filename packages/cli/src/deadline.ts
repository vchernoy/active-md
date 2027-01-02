import type { RenderMessage } from '@vchernoy/remark-active';
import { evaluateExplicit, evaluateStandard, type ExplicitResult, type StandardResult, type WorkerJob } from './evaluate.js';
import { runInWorker } from './run-worker.js';
import { skippedScenarios } from './scenarios.js';

type ExplicitInputs = Omit<Extract<WorkerJob, { kind: 'explicit' }>, 'kind'>;

const timedOut = (timeoutMs: number): RenderMessage => ({ severity: 'error', message: `Check timed out after ${timeoutMs} ms.` });
const NO_ANSWER = { error: 'Cannot render Markdown input.' };

/** Check a document on its own: in this thread, or with a deadline in a worker. */
export async function checkStandard(source: string, timeoutMs: number | undefined): Promise<StandardResult> {
  if (timeoutMs === undefined) return evaluateStandard(source);
  const outcome = await runInWorker({ kind: 'standard', source }, timeoutMs);
  if (outcome.kind === 'timeout') return { messages: [timedOut(timeoutMs)] };
  return outcome.kind === 'reply' && outcome.reply.kind === 'standard' ? outcome.reply.result : NO_ANSWER;
}

/** The same for a document with a module snapshot or scenarios; a check that is stopped has run no scenario. */
export async function checkExplicit({ source, entries, scenarios, strict }: ExplicitInputs, timeoutMs: number | undefined): Promise<ExplicitResult> {
  if (timeoutMs === undefined) return evaluateExplicit(source, entries, scenarios, strict);
  const outcome = await runInWorker({ kind: 'explicit', source, entries, scenarios, strict }, timeoutMs);
  if (outcome.kind === 'timeout') return { messages: [timedOut(timeoutMs)], ...(scenarios ? { results: skippedScenarios(scenarios) } : {}) };
  return outcome.kind === 'reply' && outcome.reply.kind === 'explicit' ? outcome.reply.result : NO_ANSWER;
}
