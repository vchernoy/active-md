import type { Format } from '@vchernoy/calc';
import type { ContainerDirective } from 'mdast-util-directive';
import type { ConstantControlValueFn, FormatAttrFn } from './directive-context.js';
import { ticksOf } from './numberline-ticks.js';

/** The axis of a number line, which is constant: its ends, its ticks with the step= they came from, and the format of its numbers. */
export type NumberlineOptions = { min: number; max: number; step: number | undefined; ticks: readonly number[]; format: Format };
type Attributes = NonNullable<ContainerDirective['attributes']>;

/** Reads the options of a number line, or gives a message. */
export function readNumberlineOptions(attrs: Attributes, ctx: { constantControlValue: ConstantControlValueFn; formatAttribute: FormatAttrFn }): NumberlineOptions | string {
  if (Object.keys(attrs).some(key => !['min', 'max', 'ticks', 'format'].includes(key))) return 'numberline accepts only min, max, ticks and format';
  if (attrs.min === undefined || attrs.max === undefined) return 'numberline needs min= and max=';
  const min = ctx.constantControlValue((attrs.min ?? '').trim(), 'min');
  const max = ctx.constantControlValue((attrs.max ?? '').trim(), 'max');
  if (typeof min === 'string') return min;
  if (typeof max === 'string') return max;
  if (!(min < max)) return `min must be less than max (got ${min} and ${max})`;
  let step: number | undefined;
  if (attrs.ticks !== undefined) {
    const parsed = ctx.constantControlValue((attrs.ticks ?? '').trim(), 'ticks');
    if (typeof parsed === 'string') return parsed;
    if (!(parsed > 0)) return 'ticks must be greater than 0';
    step = parsed;
  }
  const ticks = ticksOf(min, max, step);
  if (!ticks) return 'ticks gives more than 50 ticks; use a larger step';
  const format = ctx.formatAttribute(attrs.format);
  if (typeof format === 'string') return format;
  return { min, max, step, ticks, format };
}

/** The attributes of the figure that carry the options to the runtime. */
export function numberlineOptionProperties(attrs: Attributes, { min, max, step }: NumberlineOptions): Record<string, string | string[]> {
  return {
    className: ['active-chart', 'active-numberline'], dataActiveChart: 'numberline',
    dataActiveMin: String(min), dataActiveMax: String(max), ...(step !== undefined ? { dataActiveTicks: String(step) } : {}),
    ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}),
  };
}
