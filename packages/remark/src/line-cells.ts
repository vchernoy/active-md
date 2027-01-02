import type { RowsResult } from '@vchernoy/calc';
import type { NumberResult } from './number-results.js';

/** Series of one line chart: one per chart color. */
export const MAX_SERIES = 8;

/** A line chart's template: an optional x expression (`x=`) and its series lines. */
export type LineTemplate = {
  x?: string;
  series: readonly { label: string; value: string; color: number; show?: string }[];
};

/** The expressions evaluated for each shown row, in a fixed order: x (when given), then each series' value. */
export function lineCells(t: LineTemplate): string[] {
  return [...(t.x !== undefined ? [t.x] : []), ...t.series.map(s => s.value)];
}

/** Each shown row's x result, or undefined without `x=`. */
export function xResults(t: LineTemplate, result: RowsResult<NumberResult>): NumberResult[] | undefined {
  return t.x !== undefined ? result.cells.map(cells => cells[0]!) : undefined;
}

/** A result that can be drawn, or is a gap on purpose; anything else is an error. */
const checkPoint = (r: NumberResult): NumberResult =>
  (r.kind === 'none' || r.kind === 'error' || Number.isFinite(r.value) ? r : { kind: 'error', message: 'a line value must be a finite number' });

/** Each series' results, one for every shown row; undefined for a hidden series. */
export type SeriesPoints = (NumberResult[] | undefined)[];

/** Reads and checks the results of the shown series. */
export function seriesPoints(t: LineTemplate, result: RowsResult<NumberResult>, shown: readonly boolean[]): SeriesPoints {
  const first = t.x !== undefined ? 1 : 0;
  return t.series.map((_, s) => (shown[s] ? result.cells.map(cells => checkPoint(cells[first + s]!)) : undefined));
}
