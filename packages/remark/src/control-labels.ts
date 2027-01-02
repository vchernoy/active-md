import { DEFAULT_LIMITS, formatNumber, type Limits } from '@vchernoy/calc';
import type { Paragraph, Parent } from 'mdast';
import type { VFile } from 'vfile';
import type { AtFn, Directive as ControlDirective, ReportFn, Session } from './directive-context.js';
import type { ChoiceValue } from './option-rows.js';
import { labelSource, labelText, nestedLabelControl } from './plugin-helpers.js';
import { numericBinding } from './numeric-binding.js';
import type { StringOutput } from './string-output.js';
import { blockSpaceHint, scanPlaceholders } from './placeholder-scan.js';


/** Shared quotas and dependency checks remain owned by document traversal (#775). */
export type ControlLabelContext = {
  file: VFile;
  session: Session;
  options: { limits?: Limits; locale?: string };
  renderLimits: { labelExpressions: number };
  textOutput: StringOutput;
  readsInput: (compiled: { deps: ReadonlySet<string>; sourceDeps: ReadonlySet<string> }) => boolean;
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
  /** A constant label as plain text. `copies`: how many times the page repeats it, for the budget of Calc text. `of`: what it is a label of, for the messages. */
  return function controlLabel(node: ControlDirective | Paragraph, optionValue?: ChoiceValue, copies = 1, of: 'control' | 'chart' = 'control'): string {
    warnAboutControl(node, ctx);
    const source = labelSource(node, file);
    if (!source.includes('{{')) return labelText(node, file);
    const literals = typeof optionValue === 'number' ? new Map([['value', optionValue]]) : undefined;
    const limit = Math.min(4096, (options.limits ?? DEFAULT_LIMITS).maxSourceLength);
    const fail = (message: string) => {
      report({ message: `${of} label: ${message}`, severity: 'error' }, at(node));
      return source;
    };
    if (source.length > limit) return fail('interpolated label exceeds the source limit');
    let rendered = '';
    const scan = scanPlaceholders(source, { escapes: true });
    if (scan.unclosed !== undefined) return fail('unclosed interpolation');
    if (scan.malformed !== undefined) return fail('malformed interpolation: inner braces must form a Calc block, as in {{ { y = 2; y } }}');
    for (const piece of scan.parts) {
      if (typeof piece === 'string') { rendered += piece; continue; }
      if (++renderLimits.labelExpressions > 256) return fail('document exceeds 256 label expressions');
      const placeholder = piece.source.trim();
      if (!placeholder) return fail('malformed interpolation');
      const { expression, format, problem } = numericBinding(placeholder);
      if (problem) return fail(problem);
      if (typeof optionValue === 'string' && expression === 'value') {
        if (format) return fail('a string option cannot have a numeric format');
        // Append after scanning. The option itself never becomes Calc or Markdown source.
        const result = textOutput.accept({ kind: 'string', value: optionValue });
        if (result.kind === 'error') return fail(result.message);
        rendered += result.value;
        continue;
      }
      const compiled = session.compileDisplay(expression, 'control-label', literals);
      if (typeof optionValue === 'string' && compiled.sourceDeps.has('value'))
        return fail('use {{value}} alone to show a string option');
      const diagnostic = compiled.diagnostics[0];
      if (diagnostic) return fail(diagnostic.message + blockSpaceHint(source, piece));
      if (readsInput(compiled)) return fail(`interpolation depends on a Calc input. ${of === 'control' ? 'Control labels use' : 'This label uses'} constants. Use :value beside the ${of} to show a live result`);
      if (compiled.string) {
        // A string that reads no input is a constant (#605): plain text, never Markdown, Calc or HTML.
        if (format) return fail('format requires a number');
        const result = textOutput.accept(compiled.evaluate(), undefined, copies);
        if (result.kind !== 'string') return fail(result.kind === 'error' ? result.message : 'interpolation needs a constant');
        rendered += result.value;
        continue;
      }
      if (compiled.constant === undefined || !Number.isFinite(compiled.constant)) {
        const result = compiled.evaluate();
        return fail(result.kind === 'error' ? result.message : 'interpolation needs a proven finite numeric constant');
      }
      rendered += formatNumber(compiled.constant, format, options.locale);
    }
    return rendered;
  };
}
