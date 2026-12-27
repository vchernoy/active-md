// The Worker side of bounded rendering. The published dist/render-worker.js is this file bundled with
// its dependencies (scripts/bundle-render-worker.mjs); `serveRender` is its only export.
import { renderJob } from './render-job.js';
import type { RenderRequest } from './render-protocol.js';

/**
 * Answer render requests from `createRenderClient`. Call it only inside the host's own dedicated
 * Worker entry point: `serveRender(self)`. It reports readiness once it has loaded.
 */
export function serveRender(scope: unknown): void {
  const port = scope as {
    onmessage: ((event: MessageEvent<RenderRequest>) => void) | null;
    postMessage(message: unknown): void;
  };
  port.onmessage = ({ data }) => {
    if (!data || typeof data !== 'object' || typeof data.id !== 'number') return;
    port.postMessage({ id: data.id, ...renderJob(data) });
  };
  port.postMessage({ kind: 'ready' });
}
