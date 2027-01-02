import type { Result, ScalarResult } from '@vchernoy/calc';
import type { NumberResult } from './number-results.js';
import type { LabelPart } from './row-label.js';

/**
 * The row template of a generated bar chart: the `::bar` line's label and show=, and either its
 * value= and color (plain) or its `::segment` lines (stacked).
 */
export type BarsTemplate = {
  label: readonly LabelPart[];
  show?: string;
  value?: string;
  color?: number;
  segments?: readonly { label: string; value: string; color: number; show?: string }[];
};

/** How many of `barsCells` are label placeholders: the first ones, the only cells that may be strings (`displayColumns`). */
export function barsLabelCells(t: BarsTemplate): number {
  return t.label.filter(p => typeof p !== 'string').length;
}

/** How many of `barsCells` may be a missing number (#547): the first ones, up to the show conditions, which decide. */
export function barsMissingCells(t: BarsTemplate): number {
  return barsLabelCells(t) + (t.segments?.length ?? 1);
}

/** The expressions evaluated for each shown row, in a fixed order: label placeholders, then values, then show conditions. */
export function barsCells(t: BarsTemplate): string[] {
  const values = t.segments ? t.segments.map(s => s.value) : [t.value ?? ''];
  const shows = [...(t.show !== undefined ? [t.show] : []), ...(t.segments ?? []).flatMap(s => (s.show !== undefined ? [s.show] : []))];
  const labels = t.label.flatMap(p => (typeof p === 'string' ? [] : [p.expression]));
  return [...labels, ...values, ...shows];
}

/** A row's results by what they are for. `values`: one, or one for each segment. `segmentShows`: for each segment, undefined without a show=. */
export type BarsResults = { label: ScalarResult[]; values: NumberResult[]; show: Result | undefined; segmentShows: (Result | undefined)[] };

/** Takes a row's results apart: the inverse of `barsCells`. */
export function readBarsCells(t: BarsTemplate, cells: readonly ScalarResult[]): BarsResults {
  const labels = barsLabelCells(t), decisions = barsMissingCells(t);
  // Only the label cells are compiled for display, so the others are numbers or errors, and only a value may be missing.
  const values = cells.slice(labels, decisions) as NumberResult[];
  let next = decisions;
  const read = (source: string | undefined) => (source !== undefined ? cells[next++] as Result : undefined);
  const show = read(t.show);
  return { label: cells.slice(0, labels), values, show, segmentShows: (t.segments ?? []).map(s => read(s.show)) };
}
