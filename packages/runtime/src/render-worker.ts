import { renderActive } from '@vchernoy/remark-active';
import { resultFits, sourceFits, type RenderJobOutcome, type RenderRequest } from './render-protocol.js';

/** Only the sanitized public result crosses the boundary; never the executable/internal Program. */
export function renderJob(request: Omit<RenderRequest, 'id'>): RenderJobOutcome {
  const { markdown, options, bounds } = request;
  if (!sourceFits(markdown, bounds.maxSourceBytes)) return { kind: 'source-size' };
  try {
    const { html, messages, quiz } = renderActive(markdown, options);
    const payload = { html, messages, ...(quiz ? { quiz } : {}) };
    return resultFits(payload, bounds.maxResultBytes, bounds.maxMessages) ? { kind: 'ok', payload } : { kind: 'result-size' };
  } catch {
    // Errors can contain document source. Do not log or relay exception details.
    return { kind: 'render-error' };
  }
}

/** The part of a dedicated Worker's global scope that `serveRender` uses. */
export type RenderWorkerScope = {
  onmessage: ((event: MessageEvent) => unknown) | null;
  postMessage(message: unknown): void;
};

/**
 * Answer render requests from `createRenderClient`. Call it only inside the host's own dedicated
 * Worker entry point: `serveRender(self)`. It reports readiness once its imports have loaded.
 */
export function serveRender(scope: unknown): void {
  const port = scope as RenderWorkerScope;
  port.onmessage = ({ data }: MessageEvent<RenderRequest>) => {
    if (!data || typeof data !== 'object' || typeof data.id !== 'number') return;
    port.postMessage({ id: data.id, ...renderJob(data) });
  };
  port.postMessage({ kind: 'ready' });
}
