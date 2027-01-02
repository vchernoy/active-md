import type { Paragraph } from 'mdast';
import type { LeafDirective, TextDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import { numericBinding, type NumericBinding } from './numeric-binding.js';
import { labelSource, labelValues } from './plugin-helpers.js';
import { blockSpaceHint, scanPlaceholders, type PlaceholderMatch } from './placeholder-scan.js';

/** A :value[expression]{…} in a label. `start` and `end`: its place in the source of the label. */
export type LabelValue = { kind: 'value'; expression: string; node: TextDirective; start: number; end: number };
/** A {{expression | format}} in a label. `problem`: why it can't be read. `hint`: what to add to a message of Calc about it. */
export type LabelPlaceholder = NumericBinding & { kind: 'placeholder'; hint: string };
/** A piece of a label: text as the page shows it, or an expression. */
export type LabelPiece = string | LabelPlaceholder | LabelValue;

/** A chart title or item label as its author wrote it. */
export type ChartLabelSource = { source: string; values: LabelValue[] };

/** Finds the source of a label and its :value directives, in order. */
export function chartLabelSource(node: LeafDirective | Paragraph, file: VFile): ChartLabelSource {
  const values: TextDirective[] = [];
  labelValues(node, values);
  const base = node.children[0]?.position?.start.offset ?? 0;
  return {
    source: labelSource(node, file),
    values: values.map(value => ({
      kind: 'value', expression: labelSource(value, file).trim(), node: value,
      start: (value.position?.start.offset ?? base) - base, end: (value.position?.end.offset ?? base) - base,
    })),
  };
}

/** The text before each :value of a label, and after the last one. No placeholder goes across a :value. */
export function textsAround({ source, values }: ChartLabelSource): string[] {
  const texts: string[] = [];
  let cursor = 0;
  for (const { start, end } of values) {
    texts.push(source.slice(cursor, start));
    cursor = end;
  }
  texts.push(source.slice(cursor));
  return texts;
}

/**
 * Reads a label into its pieces, in order. A `problem` is in the text after the last piece: a text with a {{…}} that
 * doesn't close, or with braces that are no block, gives no pieces.
 */
export function readChartLabel(label: ChartLabelSource): { pieces: LabelPiece[]; problem?: string } {
  const pieces: LabelPiece[] = [];
  for (const [i, text] of textsAround(label).entries()) {
    const scan = scanPlaceholders(text, { escapes: true });
    if (scan.unclosed !== undefined) return { pieces, problem: 'unclosed interpolation' };
    if (scan.malformed !== undefined) return { pieces, problem: 'malformed interpolation: inner braces must form a Calc block, as in {{ { y = 2; y } }}' };
    for (const part of scan.parts) pieces.push(typeof part === 'string' ? part : readPlaceholder(part, text));
    const value = label.values[i];
    if (value) pieces.push(value);
  }
  return { pieces };
}

function readPlaceholder(match: PlaceholderMatch, text: string): LabelPlaceholder {
  const inner = match.source.trim();
  const binding: NumericBinding = inner ? numericBinding(inner) : { expression: '', problem: 'malformed interpolation' };
  return { kind: 'placeholder', ...binding, hint: blockSpaceHint(text, match) };
}
