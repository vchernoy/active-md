import { renderActive } from '@vchernoy/remark-active';
import { resultFits, sourceFits, type RenderJobOutcome, type RenderRequest } from './render-protocol.js';

/** Only the sanitized public result crosses the boundary; never the executable/internal Program. */
export function renderJob(request: Omit<RenderRequest, 'id'>): RenderJobOutcome {
  const { markdown, options, bounds } = request;
  if (!sourceFits(markdown, bounds.maxSourceBytes)) return { kind: 'source-size' };
  try {
    const { html, messages, quiz } = renderActive(markdown, options);
    const payload = { html: request.diagnosticsOnly === true ? '' : html, messages, ...(quiz ? { quiz } : {}) };
    return resultFits(payload, bounds.maxResultBytes, bounds.maxMessages) ? { kind: 'ok', payload } : { kind: 'result-size' };
  } catch {
    // Errors can contain document source. Do not log or relay exception details.
    return { kind: 'render-error' };
  }
}
