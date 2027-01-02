import type { Paragraph, Parent } from 'mdast';
import type { LeafDirective, TextDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import { numericBinding, type NumericBinding } from './numeric-binding.js';
import { isLiteralDirective, labelSource, labelText, labelValues, sourceOf } from './plugin-helpers.js';
import { blockSpaceHint, scanPlaceholders, type PlaceholderMatch } from './tex.js';

/** A :value[expression]{…} in a label. `start` and `end`: its place in the source of the label. */
export type LabelValue = { kind: 'value'; expression: string; node: TextDirective; start: number; end: number };
/** A {{expression | format}} in a label. `problem`: why it can't be read. `hint`: what to add to a message of Calc about it. */
export type LabelPlaceholder = NumericBinding & { kind: 'placeholder'; hint: string };
/** A piece of a label: text as the page shows it, or an expression. */
export type LabelPiece = string | LabelPlaceholder | LabelValue;

/** A chart title or item label as its author wrote it. */
export type ChartLabelSource = { source: string; values: LabelValue[] };

/** Finds the source of a label and its :value directives, in order. */
export function chartLabelSource(label: LeafDirective | Paragraph, file: VFile): ChartLabelSource {
  const found: TextDirective[] = [];
  labelValues(label, found);
  const source = labelSource(label, file), base = label.children[0]?.position?.start.offset;
  const values: LabelValue[] = [];
  for (const node of found) {
    const start = node.position?.start.offset, end = node.position?.end.offset;
    if (base === undefined || start === undefined || end === undefined) return writeLabel(label, file);
    values.push(labelValue(node, start - base, end - base, file));
  }
  return { source, values };
}

const labelValue = (node: TextDirective, start: number, end: number, file: VFile): LabelValue =>
  ({ kind: 'value', expression: labelSource(node, file).trim(), node, start, end });

/** A label with a :value that isn't in the source, as a plugin makes it: its source is its text, with each :value in its place. */
function writeLabel(label: Parent, file: VFile): ChartLabelSource {
  const values: LabelValue[] = [];
  let source = '';
  const write = (parent: Parent): void => {
    for (const node of parent.children) {
      const start = source.length;
      if (node.type === 'textDirective' && node.name === 'value') {
        source += sourceOf(node, file);
        values.push(labelValue(node, start, source.length, file));
      } else if ('children' in node && !isLiteralDirective(node)) write(node);
      else source += labelText(node, file);
    }
  };
  write(label);
  return { source, values };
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
