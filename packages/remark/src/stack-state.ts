import { itemValues } from './chart-values.js';
import type { NumberResult } from './number-results.js';

/** `sum`: segments add up from 0 (negatives below it); `percent`: each bar is normalized to 100%. */
export type BarStack = 'sum' | 'percent';
export const BAR_STACKS: readonly BarStack[] = ['sum', 'percent'];

/** A stacked chart's values, `[bar][segment]`; hidden items are 0. An error names the bar and segment. `missing`: which segments have no number, when any has none. */
export type StackState =
  | { kind: 'ok'; values: number[][]; missing?: boolean[][] }
  | { kind: 'error'; bar: number; segment: number; message: string };

/**
 * Checks a stacked chart: every shown segment needs a finite number, and with `percent` one of 0 or more. `shown[b][s]`
 * says whether segment s of bar b is shown (the bar's and the segment's own show= together); hidden ones are not checked.
 * A missing segment (#547) is not drawn, and the shares of `percent` are of the segments that are there.
 */
export function stackState(results: readonly (readonly NumberResult[])[], shown: readonly (readonly boolean[])[], stack: BarStack): StackState {
  const problemOf = (value: number) => (stack === 'percent' && value < 0 ? `stack=percent needs values of 0 or more (got ${value})` : undefined);
  const values: number[][] = [];
  const missing: boolean[][] = [];
  for (const [bar, row] of results.entries()) {
    const read = itemValues(row, segment => shown[bar]?.[segment] === true, 'segment', problemOf);
    if ('message' in read) return { kind: 'error', bar, segment: read.index, message: read.message };
    values.push(read.values);
    missing.push(read.missing);
  }
  return { kind: 'ok', values, ...(missing.some(row => row.includes(true)) ? { missing } : {}) };
}
