import type { Result } from '@vchernoy/calc';
import type { NumberResult } from './number-results.js';

/** The status of a chart whose items are all hidden by show= (#372): neutral, since nothing is wrong or zero. */
export const NOTHING_SHOWN = 'Nothing to show.';

/** Whether a `show=` result shows its item: only a value of 0 hides it; an error leaves it shown. */
export function shownBy(result: Result | undefined): boolean {
  return result === undefined || result.kind === 'error' || result.value !== 0;
}

/**
 * The number to draw for each item, and which of the shown items have none (#547). A hidden item and a missing number
 * are 0, so nothing is drawn for them.
 */
export type ItemValues = { values: number[]; missing: boolean[] };

/**
 * Reads the results of a chart's items, or says which item can't be drawn and why. An item hidden by show= (#364) is not
 * checked. `problemOf`: what the chart has against a finite number.
 */
export function itemValues(results: readonly NumberResult[], isShown: (index: number) => boolean, what: 'slice' | 'bar' | 'segment', problemOf?: (value: number) => string | undefined): ItemValues | { index: number; message: string } {
  const values: number[] = [];
  for (const [index, r] of results.entries()) {
    if (!isShown(index) || r.kind === 'none') { values.push(0); continue; }
    if (r.kind === 'error') return { index, message: r.message };
    const problem = Number.isFinite(r.value) ? problemOf?.(r.value) : `a ${what} value must be a finite number`;
    if (problem !== undefined) return { index, message: problem };
    values.push(r.value);
  }
  return { values, missing: results.map((r, index) => r.kind === 'none' && isShown(index)) };
}
