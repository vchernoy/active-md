import type { ConstantControlValueFn } from './directive-context.js';
import type { ControlAttributes, NumberInput, Widget } from './input-target.js';
import { offStepMessage, onStep, sliderStep } from './plugin-helpers.js';

/** The numbers that a box or slider takes. An end is open if neither the control nor its input gives it; `step` is the author's step=. */
export type InputRange = { lo: number | undefined; hi: number | undefined; step: number | undefined };

export const showRange = ({ lo, hi }: Pick<InputRange, 'lo' | 'hi'>): string => `${lo ?? '…'}..${hi ?? '…'}`;

/** Reads min=, max= and step=, which can only narrow the range of the input, or gives a message. */
export function readRange(attrs: ControlAttributes, widget: Widget, { name, range }: Pick<NumberInput, 'name' | 'range'>, constantControlValue: ConstantControlValueFn): InputRange | string {
  const read = (key: 'min' | 'max' | 'step') => {
    const raw = attrs[key];
    return raw === undefined || raw === null || raw === '' ? undefined : constantControlValue(raw, key);
  };
  // All three are evaluated before the first problem is given: each uses steps of the page.
  const min = read('min'), max = read('max'), step = read('step');
  if (typeof min === 'string') return min;
  if (typeof max === 'string') return max;
  if (typeof step === 'string') return step;
  const lo = min ?? range?.min, hi = max ?? range?.max;
  if (range && ((lo !== undefined && lo < range.min) || (hi !== undefined && hi > range.max)))
    return `${lo !== undefined && lo < range.min ? `min ${lo}` : `max ${hi}`} is outside ${name}'s range ${range.min}..${range.max}; min and max can only narrow it`;
  if (widget === 'slider' && (lo === undefined || hi === undefined)) return `a slider needs a range: give ${name} "in a..b" or min and max`;
  if (lo !== undefined && hi !== undefined && lo > hi) return `min ${lo} is greater than max ${hi}`;
  if (step !== undefined && step <= 0) return 'step must be positive';
  return { lo, hi, step };
}

/**
 * Why the control can't show the value that the input starts with. The browser would silently clamp a value outside the
 * range, or snap it to the step, and the page would disagree with the model. `formatted`: a box with format=.
 */
export function startProblem(name: string, start: number, { lo, hi, step }: InputRange, formatted: boolean): string | undefined {
  if ((lo !== undefined && start < lo) || (hi !== undefined && start > hi)) return `${name} starts at ${start}, outside this control's range ${showRange({ lo, hi })}`;
  // HTML measures steps from min, or from the value attribute when there is no min. A formatted box is a text box: the
  // arrow keys and step buttons add the step to the current value (stepBox), so nothing snaps and any start is fine.
  const base = lo ?? start;
  return step === undefined || formatted || onStep(start, base, step) ? undefined : offStepMessage(name, start, base, step);
}

/** The step of the element. Without step=, a slider gets about 100 positions if one of them is the start; everything else takes any number. */
export function elementStep(widget: Widget, start: number, { lo, hi, step }: InputRange): number | 'any' {
  if (step !== undefined) return step;
  if (widget !== 'slider' || lo === undefined || hi === undefined) return 'any';
  const inferred = sliderStep(lo, hi);
  return onStep(start, lo, inferred) ? inferred : 'any';
}
