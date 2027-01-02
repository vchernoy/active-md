import type { LeafDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import { MAX_FLOW_PLACEHOLDERS } from './flow-syntax.js';
import { numericBinding } from './numeric-binding.js';
import { labelSource } from './plugin-helpers.js';
import { scanPlaceholders } from './placeholder-scan.js';
import type { LabelPart } from './row-label.js';

export type RowLabelContext = {
  file: VFile;
  /** The document's count of label expressions, shared with every other label. */
  limits: { labelExpressions: number };
};

/** Reads the label of a generated chart's ::bar line: text with live {{expr | fmt}} placeholders that read `row`. A string is the problem. */
export function readRowLabel(line: LeafDirective, { file, limits }: RowLabelContext): LabelPart[] | string {
  const scan = scanPlaceholders(labelSource(line, file).trim(), { escapes: true });
  if (scan.unclosed !== undefined) return 'unclosed {{ in the bar label';
  if (scan.malformed !== undefined) return 'malformed {{…}} in the bar label: inner braces must form a Calc block, as in {{ { y = 2; y } }}';
  const label: LabelPart[] = [];
  let placeholders = 0;
  for (const piece of scan.parts) {
    if (typeof piece === 'string') { label.push(piece); continue; }
    if (placeholders++ >= MAX_FLOW_PLACEHOLDERS) return `a bar label can have at most ${MAX_FLOW_PLACEHOLDERS} {{…}} placeholders`;
    if (++limits.labelExpressions > 256) return 'document exceeds 256 label expressions';
    const source = piece.source.trim();
    if (!source) return 'malformed {{…}} in the bar label';
    const { expression, spec, problem } = numericBinding(source);
    if (problem) return `in {{${source}}}: ${problem}`;
    label.push({ expression, ...(spec !== undefined ? { format: spec } : {}) });
  }
  if (!label.some(part => typeof part !== 'string' || part.trim())) return 'the ::bar line needs a nonempty bracket label, e.g. ::bar[Year {{row.year}}]';
  return label;
}
