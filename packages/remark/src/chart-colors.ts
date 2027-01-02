/** Colors of charts cycle through this many CSS variables (`--active-chart-1` …). */
export const CHART_COLORS = 8;

/** A chart color: an explicit 1–CHART_COLORS, else the fallback. */
export function colorOf(raw: number | undefined, fallback: number): number {
  return raw !== undefined && Number.isInteger(raw) && raw >= 1 && raw <= CHART_COLORS ? raw : fallback;
}

/** A slice's color: its own `color=` (1 to CHART_COLORS) or, without one, its position. */
export function sliceColor(index: number, explicit?: number): number {
  return colorOf(explicit, (index % CHART_COLORS) + 1);
}

/** Parses a slice's (or bar's) `color=` attribute: a whole number 1–CHART_COLORS, or an error message. */
export function parseSliceColor(raw: string, what: 'slice' | 'bar' | 'segment' | 'series' | 'point' | 'range' = 'slice'): number | string {
  const n = /^\d{1,2}$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  return n >= 1 && n <= CHART_COLORS ? n : `${what} color must be a whole number from 1 to ${CHART_COLORS}`;
}
