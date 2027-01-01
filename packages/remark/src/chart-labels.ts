import { DEFAULT_LIMITS, type Format, type ScalarResult } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { Paragraph } from 'mdast';
import type { LeafDirective } from 'mdast-util-directive';
import { joinLabel, sourceLabel, textLabel, type LabelPart } from './chart-label-content.js';
import { checkPlaceholder, checkValue, hasLiveValue, type CompileLabelExpression, type LiveExpression } from './chart-label-expressions.js';
import { chartLabelSource, readChartLabel, type ChartLabelSource } from './chart-label-source.js';
import { problemSpan, repeatContent, valueSpan } from './chart-label-spans.js';
import type { ControlLabelContext, createControlLabelRenderer } from './control-labels.js';
import type { ChartLabel, NodePosition } from './directive-context.js';
import { nestedLabelControl } from './plugin-helpers.js';

/** Live and repeated chart labels share the document's existing quotas and callbacks (#775). */
export type ChartLabelContext = ControlLabelContext & {
  controlLabel: ReturnType<typeof createControlLabelRenderer>;
  showsMissing: { readonly missing: true };
  show: (result: ScalarResult, format: Format) => string;
};

/** Renders chart titles and item labels. The problems of a label are reported here; the other chart-label modules only return them. */
export function createChartLabelRenderers(ctx: ChartLabelContext) {
  const { file, session, options, renderLimits, textOutput, at, report, controlLabel, showsMissing } = ctx;
  const maxLength = Math.min(4096, (options.limits ?? DEFAULT_LIMITS).maxSourceLength);
  const compile: CompileLabelExpression = expression => session.compileDisplay(expression, 'value', undefined, showsMissing);
  const reportProblem = (message: string, where: NodePosition) => report({ message: `chart label: ${message}`, severity: 'error' }, at(where));

  /**
   * A chart title or item label (#240). Without live values it is exactly controlLabel's text. With a
   * :value[expr]{format=…} or a non-constant {{expr | format}} the label is taken as written (as labels with
   * {{…}} are), constant placeholders are filled in, and each live value is the span a flow label uses for
   * its placeholders, so the runtime's value views update it. `text` is the current text (for text
   * alternatives), `name` is the label in messages (a live label's source, #392), `key` identifies the label for
   * duplicate and same-segments checks, and `content` is the label's markup: text nodes and live spans, never HTML
   * from the label. A string (#605), constant or not, is always such a span, with dir=auto as in :value. `copies`:
   * how many times the page repeats the label's text, for the budget of Calc text.
   */
  function chartLabel(node: LeafDirective | Paragraph, shown: boolean, copies = 1): ChartLabel {
    const label = chartLabelSource(node, file);
    if (!hasLiveValue(label, compile)) return textLabel(controlLabel(node).trim());
    warnAboutControl(node);
    const parts = renderParts(label, node, shown, copies);
    if (typeof parts !== 'string') return joinLabel(label.source, parts);
    reportProblem(parts, node);
    return sourceLabel(label.source);
  }

  /** Controls (:slider, :edit …) still cannot run inside a label. */
  function warnAboutControl(node: LeafDirective | Paragraph): void {
    const control = nestedLabelControl(node, true);
    if (!control) return;
    report({
      message: `:${control.name} does not run inside a label. Use {{constant}} for a fixed value or put :value beside the chart or control for a live result`,
      severity: 'warning',
    }, at(control));
  }

  /** The parts of a live label, or the problem that leaves the whole label as written. The parts before a problem have counted in the limits. */
  function renderParts(label: ChartLabelSource, node: NodePosition, shown: boolean, copies: number): LabelPart[] | string {
    if (label.source.length > maxLength) return 'label exceeds the source limit';
    const { pieces, problem } = readChartLabel(label);
    const parts: LabelPart[] = [];
    for (const piece of pieces) {
      if (typeof piece === 'string') { parts.push(piece); continue; }
      if (++renderLimits.labelExpressions > 256) return 'document exceeds 256 label expressions';
      if (piece.kind === 'placeholder') {
        const checked = checkPlaceholder(piece, compile, options.locale);
        if ('problem' in checked) return checked.problem;
        parts.push('text' in checked ? checked.text : renderValue(checked, node, shown, copies));
        continue;
      }
      const checked = checkValue(piece, compile);
      // A problem of a :value is shown in its place, as in text. It is reported whether or not the chart is shown, like
      // an invalid {{…}}: it doesn't depend on values (#392).
      if ('problem' in checked) reportProblem(checked.problem, piece.node);
      parts.push('problem' in checked ? problemSpan(checked.problem) : renderValue(checked, piece.node, shown, copies));
    }
    return problem ?? parts;
  }

  /** The span of a live value, evaluated only if the chart is shown. `where`: what a problem of its value is reported at. */
  function renderValue(value: LiveExpression, where: NodePosition, shown: boolean, copies: number): LabelPart {
    const result = shown ? textOutput.accept(value.compiled.evaluate(), undefined, copies) : undefined;
    if (result?.kind === 'error') reportProblem(`${value.expression}: ${result.message}`, where);
    return valueSpan(value, result, ctx);
  }

  /** A label's markup shown a second time (a line chart's data table): its strings are repeated text for the budget. */
  function repeatLabel(content: readonly ElementContent[], where: NodePosition): ElementContent[] {
    const { copy, problems } = repeatContent(content, textOutput);
    for (const { expression, message } of problems) reportProblem(`${expression}: ${message}`, where);
    return copy;
  }

  return { chartLabel, repeatLabel };
}
