import type { Element, ElementContent } from 'hast';
import type { ChartLabel } from './directive-context.js';
import { text } from './hast-nodes.js';

/** A span in a label with its current text. `fixedText`: its text if that can't change, also when the span is hidden and so empty. */
export type LabelSpan = { element: Element; text: string; fixedText: string | undefined };
/** A part of a label as the page shows it. */
export type LabelPart = string | LabelSpan;

/** A label without live values. */
export function textLabel(value: string): ChartLabel {
  return { text: value, name: value, key: value, content: value ? [text(value)] : [] };
}

/** A label with a problem: its source. It is still the same label as another one with that source. */
export function sourceLabel(source: string): ChartLabel {
  return { ...textLabel(source.trim()), key: sourceKey(source) };
}

/** Puts a label with live values together. It is trimmed like the plain label, and adjacent text becomes one node. */
export function joinLabel(source: string, parts: readonly LabelPart[]): ChartLabel {
  const content: ElementContent[] = [];
  let current = '', fixed: string | undefined = '';
  for (const [i, part] of parts.entries()) {
    if (typeof part !== 'string') {
      content.push(part.element);
      current += part.text;
      fixed = fixed === undefined || part.fixedText === undefined ? undefined : fixed + part.fixedText;
      continue;
    }
    const start = i === 0 ? part.trimStart() : part;
    const written = i === parts.length - 1 ? start.trimEnd() : start;
    if (!written) continue;
    current += written;
    if (fixed !== undefined) fixed += written;
    const previous = content.at(-1);
    if (previous?.type === 'text') previous.value += written;
    else content.push(text(written));
  }
  // A text that can't change identifies the label, as for a label written out. If it is empty, there is no label, so it
  // gets the message of a missing one.
  return { text: current, name: source.trim(), key: fixed ?? sourceKey(source), content: fixed === undefined || fixed.trim() ? content : [] };
}

/** What identifies a live label: its source. The first character keeps it apart from a label with the same text. */
const sourceKey = (source: string): string => `\u0000${source.trim()}`;
