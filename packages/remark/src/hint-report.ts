import type { VFile } from 'vfile';
import type { SourcePlace } from './source-places.js';

/** At most this many hints per document, so a pathological source can't flood the messages. */
export const MAX_HINTS = 50;

/**
 * Reports hints about what Markdown didn't read as the author meant, and counts them: all kinds in one report share its limit.
 * `report` says whether there was room and calls `text` only then. A caller can check `hasRoom`
 * before scanning for another hint; it need not read even one more candidate after the limit.
 */
export type HintReport = {
  hasRoom: () => boolean;
  report: (place: SourcePlace, text: () => string) => boolean;
};

export function createHintReport(file: VFile, severity: 'error' | 'warning' = 'error'): HintReport {
  let left = MAX_HINTS;
  return {
    hasRoom: () => left > 0,
    report: (place, text) => {
      if (left <= 0) return false;
      left--;
      const message = file.message(text(), { place });
      message.source = 'active-md';
      message.ruleId = severity;
      return true;
    },
  };
}
