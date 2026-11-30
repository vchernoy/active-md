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
  const total = values.reduce((a, b) => a + b, 0);
  if (!(total > 0) || !Number.isFinite(total)) return { kind: 'empty' };
  return { kind: 'ok', values, shares: values.map(v => v / total) };
}

export type PieText = { texts: string[]; status: string };

/** The legend text of each slice and the chart's status line (empty when the chart is drawn). */
export function pieTexts(state: PieState, count: number, labels: PieLabels, digits: number, format: Format, locale?: string): PieText {
  const texts = Array.from({ length: count }, () => '');
  if (state.kind === 'error') {
    texts[state.index] = `⚠ ${state.message}`;
    return { texts, status: '' };
  }
  if (state.kind === 'empty') return { texts, status: 'Nothing to show: every slice is 0.' };
  if (labels === 'none') return { texts, status: '' };
  for (let i = 0; i < count; i++) {
    const percent = formatNumber(state.shares[i]!, { kind: 'percent', digits }, locale);
    const value = formatNumber(state.values[i]!, format, locale);
    texts[i] = labels === 'percent' ? percent : labels === 'value' ? value : `${value} (${percent})`;
  }
  return { texts, status: '' };
}

/** One drawn slice: a path, or the whole disc when one slice has everything. Zero slices are not drawn. */
export type PieShape = { index: number; color: number; d?: string; full?: true };

const round = (n: number) => {
  const r = Math.round(n * 1e4) / 1e4;
  return Object.is(r, -0) ? 0 : r;
};

/** Slice geometry on the unit circle (viewBox -1 -1 2 2), clockwise from 12 o'clock. */
export function pieShapes(shares: readonly number[]): PieShape[] {
  const shapes: PieShape[] = [];
  let start = 0;
  for (const [index, share] of shares.entries()) {
    const color = (index % CHART_COLORS) + 1;
    if (share >= 1 - 1e-9) { shapes.push({ index, color, full: true }); start += share; continue; }
    if (share <= 0) continue;
    const end = start + share;
    const a0 = 2 * Math.PI * start - Math.PI / 2;
    const a1 = 2 * Math.PI * end - Math.PI / 2;
    const large = share > 0.5 ? 1 : 0;
    shapes.push({
      index, color,
      d: `M0 0L${round(Math.cos(a0))} ${round(Math.sin(a0))}A1 1 0 ${large} 1 ${round(Math.cos(a1))} ${round(Math.sin(a1))}Z`,
    });
    start = end;
  }
  return shapes;
}

/** The SVG markup for the server render: only numbers and fixed class names. */
export function pieSvg(shares: readonly number[]): string {
  const parts = pieShapes(shares).map(s => s.full
    ? `<circle class="active-chart-slice active-chart-c${s.color}" r="1"></circle>`
    : `<path class="active-chart-slice active-chart-c${s.color}" d="${s.d}"></path>`);
  return `<svg class="active-pie-svg" viewBox="-1 -1 2 2" aria-hidden="true" focusable="false">${parts.join('')}</svg>`;
}
