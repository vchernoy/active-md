import { TEXT_NAMES, isKnownName } from './directive-names.js';
import type { ProseSpan } from './prose-texts.js';
import type { SourcePlace } from './source-places.js';

/*
 * Likely mistakes in the texts of the prose. Each is found only when it is asked for, so a caller that has enough of
 * them can stop.
 */

export type ProseMistake = { place: SourcePlace; message: string };

/** An opener with a label, or a `:::when` with attributes in place of its condition. */
const MISPLACED_BLOCK = /(?<![\w:`\\]|&#58;|&#x3a;|&colon;)(:{2,})(?:([a-z][a-z0-9_-]*)\[|(when)\{)/gi;
const FAILED_WHEN = /^:{3,}when[[{]$/;
const TEMPLATE = /(?<![\\`])\{\{([^}\r\n]{1,120})\}\}/g;

/** Each `::name[` and `:::name[` in the middle of a line, where no block can start. In the source, an escape (`\:`) is still one. */
export function* findMisplaced(source: string, { start, end, opensBlock }: ProseSpan, placeOf: (offset: number) => SourcePlace): Generator<ProseMistake> {
  for (const { 0: found, 1: colons = '', 2: labelled, 3: when = '', index } of source.slice(start, end).matchAll(MISPLACED_BLOCK)) {
    const name = labelled ?? when, at = start + index;
    if (!isKnownName(name)) continue;
    const place = placeOf(at);
    // At the start of a line (with optional blockquote markers/spaces) it is a block opener, not mid-sentence prose.
    if (/^[ \t>]*$/.test(source.slice(at - place.column + 1, at))) continue;
    // So is a :::when at the start of a list item. It has a hint of its own (failed-when.ts).
    if (opensBlock && index === 0 && FAILED_WHEN.test(found)) continue;
    const inline = name.toLowerCase();
    const hint = colons === '::' && TEXT_NAMES.has(inline) ? ` or use :${inline} inline` : '';
    yield { place, message: `misplaced ${colons}${name} in prose; put block directives at the start of a line${hint}` };
  }
}

/** Each `{{…}}`, which has a meaning only in formulas and labels. `start`: where the text starts. */
export function* findTemplates(text: string, start: SourcePlace): Generator<ProseMistake> {
  for (const { 1: inner = '', index } of text.matchAll(TEMPLATE)) {
    const before = text.slice(0, index).split('\n'), expression = inner.trim();
    const place = { line: start.line + before.length - 1, column: before.length === 1 ? start.column + index : before.at(-1)!.length + 1 };
    yield { place, message: `{{${expression}}} in prose is shown as literal text; use :value[${expression}] outside math` };
  }
}
