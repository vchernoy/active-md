import { DEFAULT_LIMITS, type Limits } from '@vchernoy/calc';
import type { Paragraph, Parent } from 'mdast';
import type { VFile } from 'vfile';
import type { AtFn, Directive as ControlDirective, ReportFn, Session } from './directive-context.js';
import { readLabelConstant, type ConstantLabel, type LabelConstantContext } from './label-constants.js';
import type { ChoiceValue } from './option-rows.js';
import { scanPlaceholders } from './placeholder-scan.js';
import { labelSource, labelText, nestedLabelControl } from './plugin-helpers.js';
import type { StringOutput } from './string-output.js';

/** Shared quotas and dependency checks remain owned by document traversal (#775). */
export type ControlLabelContext = {
  file: VFile;
  session: Session;
  options: { limits?: Limits; locale?: string };
  renderLimits: { labelExpressions: number };
  textOutput: StringOutput;
  readsInput: LabelConstantContext['readsInput'];
  at: AtFn;
  report: ReportFn;
};

/** Controls (:slider, :edit …) can't run inside a label, and a :value only in that of a chart (`liveValues`). */
export function warnAboutControl(label: Parent, { at, report }: Pick<ControlLabelContext, 'at' | 'report'>, liveValues = false): void {
  const control = nestedLabelControl(label, liveValues);
  if (!control) return;
  report({
    message: `:${control.name} does not run inside a label. Use {{constant}} for a fixed value or put :value beside the chart or control for a live result`,
    severity: 'warning',
  }, at(control));
}

export function createControlLabelRenderer(ctx: ControlLabelContext) {
  const { file, session, options, renderLimits, textOutput, readsInput, at, report } = ctx;
  const maxLength = Math.min(4096, (options.limits ?? DEFAULT_LIMITS).maxSourceLength);
  const constants: LabelConstantContext = { session, locale: options.locale, textOutput, readsInput };

  /** A label with its constants filled in, or the first problem. The placeholders before a problem have counted in the limits. */
  function fillIn(label: ConstantLabel): { text: string } | { problem: string } {
    if (label.source.length > maxLength) return { problem: 'interpolated label exceeds the source limit' };
    const scan = scanPlaceholders(label.source, { escapes: true });
    if (scan.unclosed !== undefined) return { problem: 'unclosed interpolation' };
    if (scan.malformed !== undefined) return { problem: 'malformed interpolation: inner braces must form a Calc block, as in {{ { y = 2; y } }}' };
    let text = '';
    for (const piece of scan.parts) {
      if (typeof piece === 'string') { text += piece; continue; }
      if (++renderLimits.labelExpressions > 256) return { problem: 'document exceeds 256 label expressions' };
      const constant = readLabelConstant(piece, label, constants);
      if ('problem' in constant) return constant;
      text += constant.text;
    }
    return { text };
  }

  /** A constant label as plain text. `copies`: how many times the page repeats it, for the budget of Calc text. `of`: what it is a label of, for the messages. */
  return function controlLabel(node: ControlDirective | Paragraph, optionValue?: ChoiceValue, copies = 1, of: 'control' | 'chart' = 'control'): string {
    warnAboutControl(node, ctx);
    const source = labelSource(node, file);
    if (!source.includes('{{')) return labelText(node, file);
    const filled = fillIn({ source, of, optionValue, copies });
    if ('text' in filled) return filled.text;
    report({ message: `${of} label: ${filled.problem}`, severity: 'error' }, at(node));
    return source;
  };
}
