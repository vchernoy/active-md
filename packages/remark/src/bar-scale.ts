import { round4 } from './rounding.js';

/** The value axis of a bar chart, which works with parts of the largest value: 1 is that value. */
export type BarScale = {
  /** The values as such parts. */
  stacks: number[][];
  /** Where a part is on the axis, from 0 to 1. */
  at: (part: number) => number;
  /** Where 0 is, when some value is below it. */
  zero?: number;
};

/**
 * One scale for all bars of a chart, from min(0, lowest stack) to the highest stack, or to `max`, where a stack is cut. In
 * a stack, positive values add up from 0 and negative ones down from 0; a plain bar is a stack of one. Without anything to
 * draw (every value 0, and no `max`) there is no scale.
 */
export function barScale(stacks: readonly (readonly number[])[], max?: number): BarScale | undefined {
  const fixed = max !== undefined && max > 0;
  // Clamp to max first: a huge value must not shrink a tiny max to 0 when everything is scaled below.
  const clamped = fixed ? stacks.map(stack => stack.map(v => Math.min(v, max))) : stacks;
  // Scale by the largest magnitude first, so values near the numeric limit can't overflow a sum or the span.
  const m = Math.max(0, ...clamped.flat().map(Math.abs), fixed ? max : 0);
  if (m === 0 || !Number.isFinite(m)) return undefined;
  const scaled = clamped.map(stack => stack.map(v => v / m));
  // One of the values, or max, is 1 or -1 now, so the span is at least 1.
  const lo = Math.min(0, ...scaled.map(stack => stack.reduce((sum, v) => sum + Math.min(v, 0), 0)));
  const hi = fixed ? max / m : Math.max(0, ...scaled.map(stack => stack.reduce((sum, v) => sum + Math.max(v, 0), 0)));
  const at = (part: number) => (Math.min(Math.max(part, lo), hi) - lo) / (hi - lo);
  return { stacks: scaled, at, ...(lo < 0 ? { zero: round4(at(0)) } : {}) };
}
