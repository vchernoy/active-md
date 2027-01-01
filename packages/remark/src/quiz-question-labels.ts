import { DEFAULT_LIMITS, parseFormat, type Limits } from '@vchernoy/calc';
import type { Paragraph } from 'mdast';
import type { LeafDirective, TextDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import { SHOWS_MISSING, type NodePosition, type Session } from './directive-context.js';
import { MAX_FLOW_LABEL, MAX_FLOW_PLACEHOLDERS } from './flow.js';
import { numericBinding, type NumericBinding } from './numeric-binding.js';
import { labelSource, labelValues } from './plugin-helpers.js';
import { scanPlaceholders } from './tex.js';

/** What the checks of a question's content need (quiz-question-check.ts). */
export type QuestionCheckContext = {
  file: VFile;
  session: Session;
  limits: Limits | undefined;
  /** Reports at `where` if a quiz can't read one of these names. True if it can read them all. */
  checkReads: (where: NodePosition, names: ReadonlySet<string>) => boolean;
};

/**
 * The {{…}} placeholders of a label, given as the texts between its :value spans. Undefined if one is wrong or there are
 * more than `max`: the page then shows the whole label as written, so nothing in it reads an input.
 */
export function labelBindings(texts: readonly string[], max: number): NumericBinding[] | undefined {
  const scans = texts.map(text => scanPlaceholders(text, { escapes: true }));
  if (scans.some(scan => scan.unclosed !== undefined || scan.malformed !== undefined)) return undefined;
  if (scans.reduce((count, scan) => count + scan.matches.length, 0) > max) return undefined;
  const bindings = scans.flatMap(scan => scan.matches.map(match => numericBinding(match.source.trim())));
  return bindings.some(binding => binding.problem) ? undefined : bindings;
}

/** A chart's title or the label of one of its items: its placeholders, then its :value spans. */
export function checkChartLabel(label: LeafDirective | Paragraph, where: NodePosition, { file, session, limits, checkReads }: QuestionCheckContext): void {
  const source = labelSource(label, file);
  if (source.length > Math.min(4096, (limits ?? DEFAULT_LIMITS).maxSourceLength)) return;
  const values: TextDirective[] = [];
  labelValues(label, values);
  const bindings = labelBindings(textsBetween(source, label, values), 256 - values.length);
  if (!bindings) return;
  const compiled = bindings.map(binding => session.compileDisplay(binding.expression, 'quiz-display', undefined, SHOWS_MISSING));
  // A bad placeholder makes the whole label literal, including earlier inline values.
  if (compiled.some((binding, i) => binding.diagnostics.length || (binding.string && bindings[i]!.format))) return;
  for (const binding of compiled) checkReads(where, binding.deps);
  for (const value of values) {
    const attrs = value.attributes ?? {};
    if (Object.keys(attrs).some(key => key !== 'format') || typeof parseFormat(attrs.format ?? undefined) === 'string') continue;
    const binding = session.compileDisplay(labelSource(value, file).trim(), 'quiz-display', undefined, SHOWS_MISSING);
    if (!binding.diagnostics.length && !(binding.string && attrs.format !== undefined)) checkReads(value, binding.deps);
  }
}

/** The text of a label around its :value spans, which aren't part of any placeholder. */
function textsBetween(source: string, label: LeafDirective | Paragraph, values: readonly TextDirective[]): string[] {
  const base = label.children[0]?.position?.start.offset ?? 0;
  const texts: string[] = [];
  let cursor = 0;
  for (const value of values) {
    texts.push(source.slice(cursor, (value.position?.start.offset ?? base) - base));
    cursor = (value.position?.end.offset ?? base) - base;
  }
  texts.push(source.slice(cursor));
  return texts;
}

/** The label of a flowchart's node or edge: plain text with live placeholders. */
export function checkFlowLabel(node: LeafDirective, { file, session, checkReads }: QuestionCheckContext): void {
  const source = labelSource(node, file).trim();
  const bindings = source.length <= MAX_FLOW_LABEL ? labelBindings([source], MAX_FLOW_PLACEHOLDERS) : undefined;
  if (!bindings) return;
  const compiled = bindings.map(binding => session.compile(binding.expression, 'quiz-display', undefined, SHOWS_MISSING));
  if (compiled.some(binding => binding.diagnostics.length)) return;
  for (const binding of compiled) checkReads(node, binding.deps);
}
