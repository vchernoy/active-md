import { barScale } from './bar-scale.js';
import { round4 } from './rounding.js';
import type { BarStack } from './stack-state.js';

/** One drawn segment: where it starts and how long it is on the unit scale, and which segment it is. */
export type StackPart = { segment: number; x: number; width: number };
export type StackLayout = { bars: StackPart[][]; zero?: number };

/** A segment from its lower to its upper end, on a scale of its own. */
type Edges = { segment: number; from: number; to: number };

/**
 * Stacked bars on one scale. `sum`: positive segments stack up from 0 and negative ones down from 0, on a scale from
 * min(0, lowest stack) to the highest stack, or to `max`, where a stack is cut. `percent`: each bar fills the scale,
 * split by its segments' shares; an all-zero bar is empty. Hidden segments (and every segment of a hidden bar) aren't drawn.
 */
export function stackLayout(values: readonly (readonly number[])[], shown: readonly (readonly boolean[])[], stack: BarStack, max?: number): StackLayout {
  const visible = values.map((row, b) => row.map((v, s) => (shown[b]?.[s] === true ? v : 0)));
  if (stack === 'percent') return { bars: visible.map(row => placeParts(shareEdges(row), v => Math.min(Math.max(v, 0), 1))) };
  const scale = barScale(visible, max);
  if (!scale) return { bars: visible.map(() => []) };
  const bars = scale.stacks.map(row => placeParts(sumEdges(row), scale.at));
  return scale.zero !== undefined ? { bars, zero: scale.zero } : { bars };
}

/** The segments that have a length, rounded at their ends, so that no gap opens between two of them. */
function placeParts(edges: readonly Edges[], at: (v: number) => number): StackPart[] {
  return edges.flatMap(({ segment, from, to }) => {
    const start = round4(at(from)), end = round4(at(to));
    return end > start ? [{ segment, x: start, width: round4(end - start) }] : [];
  });
}

/** Each segment of one bar as its share of the bar. */
function shareEdges(row: readonly number[]): Edges[] {
  // Scale by the bar's largest value first, so values near the numeric limit can't overflow the total.
  const m = Math.max(0, ...row);
  if (!(m > 0) || !Number.isFinite(m)) return [];
  const scaled = row.map(v => v / m);
  const total = scaled.reduce((a, c) => a + c, 0);
  let sum = 0;
  return scaled.map((v, segment) => ({ segment, from: sum / total, to: (sum += v) / total }));
}

/** Positive segments stack up from 0, negative ones down from 0. */
function sumEdges(row: readonly number[]): Edges[] {
  let up = 0, down = 0;
  return row.map((v, segment) => v >= 0
    ? { segment, from: up, to: (up += v) }
    : { segment, from: (down += v), to: down - v });
}
