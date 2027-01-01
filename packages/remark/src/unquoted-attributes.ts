import type { Root } from 'mdast';
import type { VFile } from 'vfile';
import { findAttributeBlocks } from './attribute-blocks.js';
import { attributeHint } from './attribute-hint.js';
import { unquoted, withWholeBlock } from './attribute-problems.js';
import { visitDirectiveText } from './directive-text.js';
import { failedWhenHint, findFailedWhens } from './failed-when.js';
import { createHintReport } from './hint-report.js';
import { createSourcePlaces } from './source-places.js';

/**
 * Unquoted attribute values end at the first space, so `{value=min(a, b)}` turns a directive into text or
 * splits its attributes, and the resulting error names the wrong cause (#163). This finds directive-shaped
 * source in literal text and reports unquoted values that continue past a space or contain
 * characters micromark forbids unquoted (#172), with the quoted spelling. It also reports a `:::when` line that
 * failed to parse (#595).
 */
export function warnUnquotedAttributes(tree: Root, file: VFile): void {
  const source = String(file.value);
  const placeOf = createSourcePlaces(source);
  const { hasRoom, report } = createHintReport(file);
  visitDirectiveText(tree, source, ({ text, start, detached, firstLine }) => {
    const hintedLines = new Set<number>();
    const blocks = findAttributeBlocks(text, start);
    for (const block of detached ? [detached, ...blocks] : blocks) {
      for (const problem of unquoted(block.body)) {
        const at = block.at + problem.at;
        const place = placeOf(at);
        if (!report(place, () => attributeHint(withWholeBlock(problem, source, at)))) return;
        hintedLines.add(place.line);
      }
    }
    if (firstLine === undefined || !hasRoom()) return;
    for (const when of findFailedWhens(source, firstLine, start + text.length)) {
      const place = placeOf(when.at);
      const hint = failedWhenHint(when, hintedLines.has(place.line));
      if (hint) {
        report(place, () => hint);
        // Return before asking the iterator to read the next line.
        if (!hasRoom()) return;
      }
    }
  });
}
