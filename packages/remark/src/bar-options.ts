import { parseFormat, type Format } from '@vchernoy/calc';
import type { ContainerDirective } from 'mdast-util-directive';
import { BAR_DIRECTIONS, type BarDirection } from './bar-drawing.js';
import { BAR_LABELS, STACK_LABELS, type BarLabels, type StackLabels } from './bar-texts.js';
import type { ConstantControlValueFn } from './directive-context.js';
import { BAR_STACKS, type BarStack } from './stack-state.js';

/** The options of every :::bars chart, written (#160, #364) or generated (#365). */
export const BARS_OPTIONS: readonly string[] = ['labels', 'format', 'max', 'direction', 'stack'];

export type BarsOptions = {
  segmented: boolean;
  direction: BarDirection;
  stack: BarStack;
  labels: BarLabels | StackLabels;
  format: Format;
  max: number | undefined;
};
type Attributes = NonNullable<ContainerDirective['attributes']>;

/**
 * Reads the chart's options, or gives a message. `segmented`: the chart has ::segment lines. `barLines` is what these
 * lines follow, for the message: a written chart has many ::bar lines, a generated one has one.
 */
export function readBarsOptions(attrs: Attributes, segmented: boolean, barLines: 'each ::bar' | 'the ::bar line', constantControlValue: ConstantControlValueFn): BarsOptions | string {
  const direction = (attrs.direction ?? 'right') as BarDirection;
  if (!BAR_DIRECTIONS.includes(direction)) return `unknown direction "${attrs.direction ?? ''}" (use right or up)`;
  if (attrs.stack !== undefined && !segmented) return `stack needs stacked bars: ::segment lines after ${barLines}`;
  const stack = (attrs.stack ?? 'sum') as BarStack;
  if (!BAR_STACKS.includes(stack)) return `unknown stack "${attrs.stack ?? ''}" (use sum or percent)`;
  const labels = (attrs.labels ?? (segmented ? 'total' : 'value')) as BarLabels | StackLabels;
  if (segmented ? !STACK_LABELS.includes(labels as StackLabels) : !BAR_LABELS.includes(labels as BarLabels)) {
    if (labels === 'total') return 'labels=total needs stacked bars (::segment lines); a plain bar shows its value with labels=value';
    return `unknown labels "${attrs.labels ?? ''}" (use ${segmented ? 'total, value or none' : 'value or none'})`;
  }
  let format: Format = { kind: 'auto' };
  if (attrs.format !== undefined) {
    const parsed = parseFormat(attrs.format ?? undefined);
    if (typeof parsed === 'string') return parsed;
    format = parsed;
  }
  let max: number | undefined;
  if (attrs.max !== undefined) {
    if (segmented && stack === 'percent') return 'max has no effect with stack=percent: every bar fills the scale';
    const parsed = constantControlValue((attrs.max ?? '').trim(), 'max');
    if (typeof parsed === 'string') return parsed;
    if (!(parsed > 0)) return 'max must be greater than 0';
    max = parsed;
  }
  return { segmented, direction, stack, labels, format, max };
}

/** The attributes of the chart's figure that carry its options to the style sheet, the server's SVG and the runtime. */
export function barsOptionProperties(attrs: Attributes, { segmented, direction, labels, max }: BarsOptions): Record<string, string | string[]> {
  return {
    className: ['active-chart', 'active-bars', ...(segmented ? ['active-bars-stacked'] : []), ...(direction === 'up' ? ['active-bars-up'] : [])], dataActiveChart: 'bars',
    ...(attrs.labels !== undefined ? { dataActiveBarLabels: labels } : {}),
    ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}),
    ...(max !== undefined ? { dataActiveBarMax: String(max) } : {}),
    ...(direction === 'up' ? { dataActiveBarDirection: 'up' } : {}),
  };
}
