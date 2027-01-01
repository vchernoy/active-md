// One guest run in its own thread, so the host can stop it on time.
import { parentPort, workerData } from 'node:worker_threads';

const { guest, archive, input } = workerData;
const { runGuest } = await import(guest);
try {
  parentPort.postMessage({ result: await runGuest(archive, input, () => parentPort.postMessage({ compiled: true })) });
} catch (e) {
  parentPort.postMessage({ failure: String(e?.message ?? e) });
}
