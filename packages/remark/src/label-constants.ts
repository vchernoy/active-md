import { formatNumber, type CompiledDisplayExpression, type Format } from '@vchernoy/calc';
import type { Session } from './directive-context.js';
import { numericBinding } from './numeric-binding.js';
import type { ChoiceValue } from './option-rows.js';
import { blockSpaceHint, type PlaceholderMatch } from './placeholder-scan.js';
import type { StringOutput } from './string-output.js';

export type LabelConstantContext = {
  session: Pick<Session, 'compileDisplay'>;
  locale: string | undefined;
  textOutput: StringOutput;
  readsInput: (compiled: { deps: ReadonlySet<string>; sourceDeps: ReadonlySet<string> }) => boolean;
};

/** The label that a {{…}} is in. */
export type ConstantLabel = {
  source: string;
  /** What it is a label of, for the messages. */
  of: 'control' | 'chart';
  /** In the label of an option, {{value}} is the option's own value. */
  optionValue: ChoiceValue | undefined;
  /** How many times the page repeats it, for the budget of Calc text. */
  copies: number;
};

/** Plain text, never Markdown, Calc or HTML; or why there is none. */
type ConstantText = { text: string } | { problem: string };

/** Reads one {{expression | format}} of a label that shows constants only: a number or a text that reads no input. */
export function readLabelConstant(placeholder: PlaceholderMatch, label: ConstantLabel, ctx: LabelConstantContext): ConstantText {
  const { session, textOutput, readsInput } = ctx, { of, optionValue } = label;
  const inner = placeholder.source.trim();
  if (!inner) return { problem: 'malformed interpolation' };
  const { expression, format, problem } = numericBinding(inner);
  if (problem) return { problem };
  if (typeof optionValue === 'string' && expression === 'value') {
    if (format) return { problem: 'a string option cannot have a numeric format' };
    // The option itself never becomes Calc or Markdown source.
    const result = textOutput.accept({ kind: 'string', value: optionValue });
    return result.kind === 'error' ? { problem: result.message } : { text: String(result.value) };
  }
  const compiled = session.compileDisplay(expression, 'control-label', typeof optionValue === 'number' ? new Map([['value', optionValue]]) : undefined);
  if (typeof optionValue === 'string' && compiled.sourceDeps.has('value')) return { problem: 'use {{value}} alone to show a string option' };
  const diagnostic = compiled.diagnostics[0];
  if (diagnostic) return { problem: diagnostic.message + blockSpaceHint(label.source, placeholder) };
  if (readsInput(compiled)) {
    return { problem: `interpolation depends on a Calc input. ${of === 'control' ? 'Control labels use' : 'This label uses'} constants. Use :value beside the ${of} to show a live result` };
  }
  return compiled.string ? constantText(compiled, format, label.copies, textOutput) : constantNumber(compiled, format, ctx.locale);
}

/** A string that reads no input is a constant (#605). */
function constantText(compiled: CompiledDisplayExpression, format: Format | undefined, copies: number, textOutput: StringOutput): ConstantText {
  if (format) return { problem: 'format requires a number' };
  const result = textOutput.accept(compiled.evaluate(), undefined, copies);
  if (result.kind === 'string') return { text: result.value };
  return { problem: result.kind === 'error' ? result.message : 'interpolation needs a constant' };
}

function constantNumber(compiled: CompiledDisplayExpression, format: Format | undefined, locale: string | undefined): ConstantText {
  if (compiled.constant !== undefined && Number.isFinite(compiled.constant)) return { text: formatNumber(compiled.constant, format, locale) };
  const result = compiled.evaluate();
  return { problem: result.kind === 'error' ? result.message : 'interpolation needs a proven finite numeric constant' };
}
