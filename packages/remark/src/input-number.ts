import type { ConstantControlValueFn, Session } from './directive-context.js';
import type { NumberControl } from './input-element.js';
import { readBoxFormat } from './input-format.js';
import { elementStep, readRange, startProblem } from './input-range.js';
import { readWidget, type ControlAttributes, type NumberInput } from './input-target.js';
import type { SharedRanges } from './shared-ranges.js';

/** What the number boxes and sliders of one document are checked against. */
export type NumberControlContext = {
  session: Pick<Session, 'get'>;
  locale: string | undefined;
  constantControlValue: ConstantControlValueFn;
  sharedRanges: Pick<SharedRanges, 'conflict'>;
  /** The inputs that have a checkbox so far. */
  toggleNames: ReadonlySet<string>;
  toggleRangeError: string;
};

/** `binary`: it takes just 0 and 1, so its input can have a checkbox too. */
export type CheckedNumberControl = NumberControl & { binary: boolean };

/**
 * The number box or slider that a directive (edit, slider or the older input) makes of a number input, or the first
 * problem. The order of the checks decides which problem the author sees first.
 */
export function readNumberControl(directive: string, attrs: ControlAttributes, input: NumberInput, ctx: NumberControlContext): CheckedNumberControl | { problem: string } {
  const { name } = input;
  const widget = readWidget(attrs.widget, directive, input);
  if (typeof widget !== 'string') return widget;
  const range = readRange(attrs, widget, input, ctx.constantControlValue);
  if (typeof range === 'string') return { problem: range };
  const conflict = ctx.sharedRanges.conflict(name, range);
  if (conflict) return { problem: conflict };
  const current = ctx.session.get(name);
  const start = current?.kind === 'value' ? current.value : input.default;
  const spec = widget === 'number' && directive === 'edit' ? attrs.format : undefined;
  const outside = startProblem(name, start, range, !!spec);
  if (outside) return { problem: outside };
  const format = spec ? readBoxFormat(spec, name, start, range.step, ctx.locale) : undefined;
  if (typeof format === 'string') return { problem: format };
  const step = elementStep(widget, start, range);
  // A box with format= steps by 1 in the page without step=, but takes any number, so it isn't binary then.
  const binary = range.lo === 0 && range.hi === 1 && step === 1;
  if (ctx.toggleNames.has(name) && !binary) return { problem: ctx.toggleRangeError };
  return { widget, start, range, step, format, binary };
}
