import type { Format, ScalarResult } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { LabelSpan } from './chart-label-content.js';
import type { LiveExpression } from './chart-label-expressions.js';
import type { ControlLabelContext } from './control-labels.js';
import { span } from './hast-nodes.js';
import { cloneContent } from './plugin-helpers.js';
import { STRING_OUTPUT_LIMIT, type StringOutput } from './string-output.js';

type SpanContext = {
  readsInput: ControlLabelContext['readsInput'];
  /** A result as text. */
  show: (result: ScalarResult, format: Format) => string;
};

/**
 * The span of a live value, which the runtime updates. `result`: its value now, or nothing in a hidden chart, where the
 * span is empty. A string is isolated text, as in :value (#605).
 */
export function valueSpan({ expression, spec, format, compiled }: LiveExpression, result: ScalarResult | undefined, ctx: SpanContext): LabelSpan {
  const text = result ? ctx.show(result, format) : '';
  const constant = compiled.string && !ctx.readsInput(compiled) ? compiled.evaluate() : undefined;
  const fixed = constant?.kind === 'string' && (!result || result.kind === 'string');
  return {
    element: span(valueClasses(result), text, {
      ...(result?.kind === 'string' ? { dir: 'auto' } : {}), dataActiveValue: expression, ...(spec ? { dataActiveFormat: spec } : {}),
    }),
    text,
    fixedText: fixed ? (result ? text : constant.value) : undefined,
  };
}

/** The span in place of a :value that can't be shown, whatever the values are. */
export function problemSpan(problem: string): LabelSpan {
  const text = `⚠ ${problem}`;
  return { element: span(['active-error'], text), text, fixedText: undefined };
}

/**
 * A copy of a label's markup for a second place on the page, such as the data table of a line chart. Its strings are
 * repeated text, so they count again in `textOutput`; one that doesn't fit shows that as its problem.
 */
export function repeatContent(content: readonly ElementContent[], textOutput: StringOutput): { copy: ElementContent[]; problems: { expression: string; message: string }[] } {
  const copy = cloneContent(content);
  const problems: { expression: string; message: string }[] = [];
  for (const part of copy) {
    const text = part.type === 'element' && part.properties.dir === 'auto' ? part.children[0] : undefined;
    if (part.type !== 'element' || text?.type !== 'text') continue;
    const result = textOutput.accept({ kind: 'string', value: text.value });
    if (result.kind !== 'error') continue;
    problems.push({ expression: String(part.properties.dataActiveValue), message: result.message });
    delete part.properties.dir;
    part.properties.className = valueClasses(result);
    text.value = `⚠ ${result.message}`;
  }
  return { copy, problems };
}

function valueClasses(result: ScalarResult | undefined): string[] {
  if (result?.kind !== 'error') return ['active-value'];
  return ['active-value', 'active-error', ...(result.message === STRING_OUTPUT_LIMIT ? ['active-text-limit'] : [])];
}
