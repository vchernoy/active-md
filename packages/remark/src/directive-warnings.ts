import type { Root } from 'mdast';
import type { VFile } from 'vfile';
import { createHintReport } from './hint-report.js';
import { findMisplaced, findTemplates } from './prose-mistakes.js';
import { proseTexts } from './prose-texts.js';
import { createSourcePlaces } from './source-places.js';

/**
 * Warn on misplaced `::name[` / `:::name[` in the middle of prose and on `{{...}}`
 * outside math/code spans, including inside prose containers like `:::note` or `:::when` (#771).
 */
export function warnProseDirectives(tree: Root, file: VFile): void {
  const source = String(file.value);
  const placeOf = createSourcePlaces(source);
  const { hasRoom, report } = createHintReport(file, 'warning');
  for (const { value, place, span } of proseTexts(tree, source)) {
    if (span) for (const { place: at, message } of findMisplaced(source, span, placeOf)) if (!report(at, () => message)) return;
    for (const { place: at, message } of findTemplates(value, place)) if (!report(at, () => message)) return;
    if (!hasRoom()) return;
  }
}
