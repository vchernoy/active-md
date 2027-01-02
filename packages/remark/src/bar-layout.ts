import { barScale } from './bar-scale.js';
import { round4 } from './rounding.js';

/** A nonzero value is drawn at least this wide (of the row), so it doesn't look like 0. */
export const MIN_BAR_WIDTH = 0.005;

/** One bar on the row's unit width: it starts at `x` and is `width` long. `zero` is where 0 is, when some value is below it. */
export type BarLayout = { bars: { x: number; width: number }[]; zero?: number };

/**
 * Places the bars on a scale from min(0, smallest) to `max` (or the largest value, at least 0). Values
 * beyond `max` are clamped to it. All zero (and no `max`) gives empty bars.
 */
export function barLayout(values: readonly number[], max?: number): BarLayout {
  const scale = barScale(values.map(v => [v]), max);
  if (!scale) return { bars: values.map(() => ({ x: 0, width: 0 })) };
  const bars = scale.stacks.map(([v]) => placeBar(v!, scale.at));
  return scale.zero !== undefined ? { bars, zero: scale.zero } : { bars };
}

function placeBar(v: number, at: (part: number) => number): { x: number; width: number } {
  let start = at(Math.min(v, 0));
  let end = at(Math.max(v, 0));
  // A tiny nonzero value still shows a sliver, grown away from zero and kept inside the row.
  if (v !== 0 && end - start < MIN_BAR_WIDTH) {
    if (v > 0) { end = Math.min(1, start + MIN_BAR_WIDTH); start = end - MIN_BAR_WIDTH; }
    else { start = Math.max(0, end - MIN_BAR_WIDTH); end = start + MIN_BAR_WIDTH; }
  }
  return { x: round4(start), width: round4(end - start) };
}

/** Lays out only the shown bars (all of them without `shown`); a hidden bar has no layout. */
export function shownBarLayout(values: readonly number[], max: number | undefined, shown?: readonly boolean[]): { bars: ({ x: number; width: number } | undefined)[]; zero?: number } {
  const keep = values.map((_, i) => !shown || shown[i] === true);
  const layout = barLayout(values.filter((_, i) => keep[i]), max);
  let next = 0;
  const bars = keep.map(k => (k ? layout.bars[next++] : undefined));
  return layout.zero !== undefined ? { bars, zero: layout.zero } : { bars };
}
