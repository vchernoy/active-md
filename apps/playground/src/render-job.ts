import { renderActive } from '@vchernoy/remark-active';
import { resultFits, sourceFits, type RenderJobOutcome, type RenderRequest } from './render-protocol';

/** Only the sanitized public result crosses the boundary; never the executable/internal Program. */
export function renderJob(request: RenderRequest): RenderJobOutcome {
  if (!sourceFits(request.text)) return { kind: 'source-size' };
  try {
    const { html, messages, quiz } = renderActive(request.text, {
      locale: request.locale, output: 'htmlAndMathml', quizManifest: true,
      highlightCode: request.colorCode ? 'viewport' : false,
    });
    const payload = { html, messages, ...(quiz ? { quiz } : {}) };
    return resultFits(payload) ? { kind: 'ok', payload } : { kind: 'result-size' };
  } catch {
    // Errors can contain document source. Do not log or relay exception details.
    return { kind: 'render-error' };
  }
}
