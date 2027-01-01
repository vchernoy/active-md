import { formatNumber, parseFormat, type CompiledMissingExpression, type DisplayResult, type Format } from '@vchernoy/calc';
import { readChartLabel, type ChartLabelSource, type LabelPlaceholder, type LabelValue } from './chart-label-source.js';

/** Compiles an expression whose value a label shows, so it can be a string or a missing number. Takes steps of the page. */
export type CompileLabelExpression = (expression: string) => CompiledMissingExpression<DisplayResult>;

/** A valid expression whose value a label shows. `spec`: its format as written, for the browser, which reads it again. */
export type LiveExpression = { expression: string; spec: string | undefined; format: Format; compiled: ReturnType<CompileLabelExpression> };

const AUTO: Format = { kind: 'auto' };

/**
 * Whether a label has a live value: a :value, or a valid {{…}} that is a string, can be missing (#547) or is not a constant.
 * What it compiles is compiled again when the label is rendered. The page's limit on steps counts both.
 */
export function hasLiveValue(label: ChartLabelSource, compile: CompileLabelExpression): boolean {
  if (label.values.length) return true;
  if (!label.source.includes('{{')) return false;
  return readChartLabel(label).pieces.some(piece => {
    if (typeof piece === 'string' || piece.kind === 'value' || piece.problem) return false;
    const compiled = compile(piece.expression);
    return !compiled.diagnostics.length && (!!compiled.string || !!compiled.missing || (compiled.constant === undefined && compiled.deps.size > 0));
  });
}

/** Checks a {{…}} of a live label: a constant number is text, and everything else is live. */
export function checkPlaceholder({ expression, format, spec, problem, hint }: LabelPlaceholder, compile: CompileLabelExpression, locale: string | undefined): LiveExpression | { text: string } | { problem: string } {
  if (problem) return { problem };
  const compiled = compile(expression);
  const diagnostic = compiled.diagnostics[0];
  if (diagnostic) return { problem: diagnostic.message + hint };
  if (compiled.string && format) return { problem: 'format requires a number' };
  if (!compiled.string) {
    if (compiled.constant !== undefined && Number.isFinite(compiled.constant)) return { text: formatNumber(compiled.constant, format ?? AUTO, locale) };
    if (!compiled.missing && !compiled.deps.size) {
      const result = compiled.evaluate();
      return { problem: result.kind === 'error' ? result.message : 'interpolation needs a proven finite numeric constant' };
    }
  }
  return { expression, spec, format: format ?? AUTO, compiled };
}

/** Checks a :value of a label. It takes only format=, and it is live also when it is a constant. */
export function checkValue({ expression, node }: LabelValue, compile: CompileLabelExpression): LiveExpression | { problem: string } {
  const attrs = node.attributes ?? {};
  const compiled = compile(expression);
  if (Object.keys(attrs).some(key => key !== 'format')) return { problem: 'a :value in a chart label accepts only format' };
  if (compiled.string && attrs.format !== undefined) return { problem: 'format requires a number' };
  const spec = attrs.format ?? undefined;
  const format = parseFormat(spec);
  if (typeof format === 'string') return { problem: format };
  const diagnostic = compiled.diagnostics[0];
  return diagnostic ? { problem: diagnostic.message } : { expression, spec, format, compiled };
}
