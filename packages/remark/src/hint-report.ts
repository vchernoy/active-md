import type { VFile } from 'vfile';
import type { SourcePlace } from './source-places.js';

/** At most this many hints per document, so a pathological source can't flood the messages. */
export const MAX_HINTS = 50;

/**
 * Reports hints about what Markdown didn't read as the author meant, and counts them: all kinds share one limit.
 * The result says whether there was room. `text` is called only then, so a hint may read the rest of its line:
 * a page with thousands of mistakes does that 50 times at most.
 */
export type ReportHint = (place: SourcePlace, text: () => string) => boolean;

export function createHintReport(file: VFile): ReportHint {
  let left = MAX_HINTS;
  return (place, text) => {
    if (left <= 0) return false;
    left--;
    const message = file.message(text(), { place });
    message.source = 'active-md';
    message.ruleId = 'error';
    return true;
  };
}
