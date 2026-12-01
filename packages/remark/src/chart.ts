import { formatNumber, type Format, type Result } from '@vchernoy/calc';

/**
 * Pie charts (#143): shared by the server render and the browser runtime. Pure: numbers in, text and
 * SVG geometry out. The SVG is built only from computed numbers and fixed class names, never from
 * document text, so it can be inserted after sanitizing (like KaTeX output).
 */

export const MAX_SLICES = 24;
/** Slice colors cycle through this many CSS variables (`--active-chart-1` …). */
export const CHART_COLORS = 8;

export type PieLabels = 'percent' | 'value' | 'both' | 'none';
export const PIE_LABELS: readonly PieLabels[] = ['percent', 'value', 'both', 'none'];

export type PieState =
  | { kind: 'ok'; values: number[]; shares: number[] }
  | { kind: 'empty' }
  | { kind: 'error'; index: number; message: string };

/** Values are weights: each slice's share is value / total. Negative values are errors; an all-zero total is empty. */
export function pieState(results: readonly Result[]): PieState {
  const values: number[] = [];
  for (const [index, r] of results.entries()) {
    if (r.kind === 'error') return { kind: 'error', index, message: r.message };
    if (!Number.isFinite(r.value)) return { kind: 'error', index, message: 'a slice value must be a finite number' };
    if (r.value < 0) return { kind: 'error', index, message: `a slice value can't be negative (got ${r.value})` };
    values.push(r.value);
  }
  // Scale by the largest weight before summing, so finite weights near the numeric limit can't overflow.
  const max = Math.max(0, ...values);
  if (max === 0) return { kind: 'empty' };
  const scaled = values.map(v => v / max);
  const total = scaled.reduce((a, b) => a + b, 0);
  return { kind: 'ok', values, shares: scaled.map(v => v / total) };
}

export type PieText = { texts: string[]; status: string };

/** The legend text of each slice and the chart's status line (empty when the chart is drawn).
 * `share` formats the percentages: a percent format (#151), or a digit count as before 0.16. */
export function pieTexts(state: PieState, count: number, labels: PieLabels, share: Format | number, format: Format, locale?: string): PieText {
  const shareFormat: Format = typeof share === 'number' ? { kind: 'percent', digits: share } : share;
  const texts = Array.from({ length: count }, () => '');
  if (state.kind === 'error') {
    texts[state.index] = `⚠ ${state.message}`;
    return { texts, status: '' };
  }
  if (state.kind === 'empty') return { texts, status: 'Nothing to show: every slice is 0.' };
  if (labels === 'none') return { texts, status: '' };
  for (let i = 0; i < count; i++) {
    const percent = formatNumber(state.shares[i]!, shareFormat, locale);
    const value = formatNumber(state.values[i]!, format, locale);
    texts[i] = labels === 'percent' ? percent : labels === 'value' ? value : `${value} (${percent})`;
  }
  return { texts, status: '' };
}

/** A slice's color: its own `color=` (1 to CHART_COLORS) or, without one, its position. */
export function sliceColor(index: number, explicit?: number): number {
  return explicit !== undefined && Number.isInteger(explicit) && explicit >= 1 && explicit <= CHART_COLORS ? explicit : (index % CHART_COLORS) + 1;
}

/** Parses a slice's `color=` attribute: a whole number 1–CHART_COLORS, or an error message. */
export function parseSliceColor(raw: string): number | string {
  const n = /^\d{1,2}$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  return n >= 1 && n <= CHART_COLORS ? n : `slice color must be a whole number from 1 to ${CHART_COLORS}`;
}

/** One drawn slice: a path, or the whole disc when one slice has everything. Zero slices are not drawn. */
export type PieShape = { index: number; color: number; d?: string; full?: true };

const round = (n: number) => {
  const r = Math.round(n * 1e4) / 1e4;
  return Object.is(r, -0) ? 0 : r;
};

/** Slice geometry on the unit circle (viewBox -1 -1 2 2), clockwise from 12 o'clock. */
export function pieShapes(shares: readonly number[], colors: readonly number[] = []): PieShape[] {
  const shapes: PieShape[] = [];
  let start = 0;
  for (const [index, share] of shares.entries()) {
    const color = sliceColor(index, colors[index]);
    if (share >= 1 - 1e-9) { shapes.push({ index, color, full: true }); start += share; continue; }
    if (share <= 0) continue;
    const end = start + share;
    const point = (t: number) => {
      const a = 2 * Math.PI * t - Math.PI / 2;
      return `${round(Math.cos(a))} ${round(Math.sin(a))}`;
    };
    // More than half the circle is drawn as two arcs through the middle: a single arc whose
    // endpoints round to the same point (a slice of nearly 100%) would not be drawn at all.
    const arcs = share > 0.5 ? `A1 1 0 0 1 ${point(start + share / 2)}A1 1 0 0 1 ${point(end)}` : `A1 1 0 0 1 ${point(end)}`;
    shapes.push({ index, color, d: `M0 0L${point(start)}${arcs}Z` });
    start = end;
  }
  return shapes;
}

/** The SVG markup for the server render: only numbers and fixed class names. */
export function pieSvg(shares: readonly number[], colors: readonly number[] = []): string {
  const parts = pieShapes(shares, colors).map(s => s.full
    ? `<circle class="active-chart-slice active-chart-c${s.color}" r="1"></circle>`
    : `<path class="active-chart-slice active-chart-c${s.color}" d="${s.d}"></path>`);
  return `<svg class="active-pie-svg" viewBox="-1 -1 2 2" aria-hidden="true" focusable="false">${parts.join('')}</svg>`;
}
