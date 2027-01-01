import type { Format, ScalarResult } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { LeafDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import type { NumberResult } from './chart.js';
import type { Session } from './directive-context.js';
import { MAX_FLOW_LABEL, MAX_FLOW_PLACEHOLDERS } from './flow.js';
import { span, text } from './hast-nodes.js';
import { numericBinding } from './numeric-binding.js';
import { labelSource } from './plugin-helpers.js';
import { blockSpaceHint, scanPlaceholders, type PlaceholderMatch } from './tex.js';

/** What labels are read with. The budget of label expressions is the document's; every other family uses it too. */
export type FlowLabelContext = {
  file: VFile;
  session: Session;
  limits: { labelExpressions: number };
  showsMissing: { readonly missing: true };
};

type LiveValue = { expression: string; spec: string | undefined; format: Format; result: NumberResult };
/** The label of a node or an edge: plain text and live values, in order. */
export type FlowLabel = (string | LiveValue)[];

/** Reads a label: text with up to MAX_FLOW_PLACEHOLDERS {{expr | format}} placeholders. A string is a problem. */
export function readFlowLabel(node: LeafDirective, shown: boolean, ctx: FlowLabelContext): FlowLabel | string {
  const source = labelSource(node, ctx.file).trim();
  if (source.length > MAX_FLOW_LABEL) return `a label can be at most ${MAX_FLOW_LABEL} characters`;
  // \{{ is a literal {{, as in control labels; placeholders may hold Calc blocks (#217).
  const scan = scanPlaceholders(source, { escapes: true });
  if (scan.unclosed !== undefined) return 'unclosed {{ in a label';
  if (scan.malformed !== undefined) return 'malformed {{…}} in a label: inner braces must form a Calc block, as in {{ { y = 2; y } }}';
  const label: FlowLabel = [];
  let values = 0;
  for (const piece of scan.parts) {
    if (typeof piece === 'string') { label.push(piece); continue; }
    if (++values > MAX_FLOW_PLACEHOLDERS) return `a label can have at most ${MAX_FLOW_PLACEHOLDERS} {{…}} placeholders`;
    const value = readValue(piece, source, shown, ctx);
    if (typeof value === 'string') return value;
    label.push(value);
  }
  return label;
}

function readValue(piece: PlaceholderMatch, source: string, shown: boolean, ctx: FlowLabelContext): LiveValue | string {
  // Flow placeholders share the document's budget of 256 label expressions.
  if (++ctx.limits.labelExpressions > 256) return 'document exceeds 256 label expressions';
  const inner = piece.source.trim();
  if (!inner) return 'malformed {{…}} in a label';
  const binding = numericBinding(inner);
  if (binding.problem) return `in {{${inner}}}: ${binding.problem}`;
  const compiled = ctx.session.compile(binding.expression, 'value', undefined, ctx.showsMissing);
  const diagnostic = compiled.diagnostics[0];
  if (diagnostic) return `in {{${inner}}}: ${diagnostic.message}${blockSpaceHint(source, piece)}`;
  const spec = inner.includes('|') ? inner.slice(inner.indexOf('|') + 1).trim() : undefined;
  return { expression: binding.expression, spec, format: binding.format ?? { kind: 'auto' }, result: shown ? compiled.evaluate() : { kind: 'value', value: 0 } };
}

/** The label's markup. Each placeholder is the markup :value uses, so the runtime's value views update it. */
export function flowLabelContent(label: FlowLabel, shown: boolean, show: (result: ScalarResult, format: Format) => string): ElementContent[] {
  return label.map(part => typeof part === 'string' ? text(part) : span(
    ['active-value', ...(part.result.kind === 'error' ? ['active-error'] : [])],
    shown ? show(part.result, part.format) : '',
    { dataActiveValue: part.expression, ...(part.spec ? { dataActiveFormat: part.spec } : {}) },
  ));
}
