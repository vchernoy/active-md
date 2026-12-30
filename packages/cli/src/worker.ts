import { parentPort } from 'node:worker_threads';
import { evaluateExplicit, evaluateStandard, type WorkerJob, type WorkerReply } from './evaluate.js';

const port = parentPort;
if (port) {
  port.once('message', (job: WorkerJob) => {
    const reply: WorkerReply = job.kind === 'standard'
      ? { kind: 'standard', result: evaluateStandard(job.source) }
      : { kind: 'explicit', result: evaluateExplicit(job.source, job.entries, job.scenarios, job.strict) };
    port.postMessage(reply);
  });
  port.postMessage({ kind: 'ready' } satisfies WorkerReply);
}
