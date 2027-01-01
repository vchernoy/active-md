import { formatNumber, type Format, type NoneResult, type Result } from '@vchernoy/calc';

/**
 * Pie charts (#143): shared by the server render and the browser runtime. Pure: numbers in, text and
 * SVG geometry out. The SVG is built only from computed numbers and fixed class names, never from
 * document text, so it can be inserted after sanitizing (like KaTeX output).
 */

/** A number a view shows: a value, an error or a missing number (#547). */
export type NumberResult = Result | NoneResult;
/** What every view shows for a missing number (#547), without its format, units or tone. */
export const MISSING_TEXT = '—';
/** Which items are missing, for a chart's state; absent when none is. In the state's values a missing item is 0, so nothing is drawn for it. */
const missingItems = <T>(flags: T, some: boolean): { missing?: T } => (some ? { missing: flags } : {});

export const MAX_SLICES = 24;
/** Slice colors cycle through this many CSS variables (`--active-chart-1` …). */
export const CHART_COLORS = 8;

export type PieLabels = 'percent' | 'value' | 'both' | 'none';
export const PIE_LABELS: readonly PieLabels[] = ['percent', 'value', 'both', 'none'];

export type PieState =
  | { kind: 'ok'; values: number[]; shares: number[]; missing?: boolean[] }
  | { kind: 'empty'; missing?: boolean[] }
  | { kind: 'error'; index: number; message: string };

/** Values are weights: each slice's share is value / total. Negative values are errors; an all-zero total is empty. A missing
 * number (#547) has no share: the other slices make up the whole. */
export function pieState(results: readonly NumberResult[], shown?: readonly boolean[]): PieState {
  const values: number[] = [];
  const absent = results.map((r, i) => r.kind === 'none' && (!shown || shown[i] === true));
  for (const [index, r] of results.entries()) {
    // A slice hidden by show= (#364) is left out: not checked, and a share of 0.
    if ((shown && !shown[index]) || r.kind === 'none') { values.push(0); continue; }
    if (r.kind === 'error') return { kind: 'error', index, message: r.message };
    if (!Number.isFinite(r.value)) return { kind: 'error', index, message: 'a slice value must be a finite number' };
    if (r.value < 0) return { kind: 'error', index, message: `a slice value can't be negative (got ${r.value})` };
    values.push(r.value);
  }
  // Scale by the largest weight before summing, so finite weights near the numeric limit can't overflow.
  const max = Math.max(0, ...values);
  const missing = missingItems(absent, absent.includes(true));
  if (max === 0) return { kind: 'empty', ...missing };
  const scaled = values.map(v => v / max);
  const total = scaled.reduce((a, b) => a + b, 0);
  return { kind: 'ok', values, shares: scaled.map(v => v / total), ...missing };
}

export type PieText = { texts: string[]; status: string };

/** The status of a chart whose items are all hidden by show= (#372): neutral, since nothing is wrong or zero. */
export const NOTHING_SHOWN = 'Nothing to show.';

/** The legend text of each slice and the chart's status line (empty when the chart is drawn).
 * `share` formats the percentages: a percent format (#151), or a digit count as before 0.16. */
export function pieTexts(state: PieState, count: number, labels: PieLabels, share: Format | number, format: Format, locale?: string, shown?: readonly boolean[]): PieText {
  const shareFormat: Format = typeof share === 'number' ? { kind: 'percent', digits: share } : share;
  const texts = Array.from({ length: count }, () => '');
  if (state.kind === 'error') {
    texts[state.index] = `⚠ ${state.message}`;
    return { texts, status: '' };
  }
  // A missing slice (#547) isn't drawn, so its row says why, with labels=none too.
  state.missing?.forEach((missing, i) => { if (missing) texts[i] = MISSING_TEXT; });
  if (state.kind === 'empty') {
    const visible = texts.filter((_, i) => !shown || shown[i]);
    const absent = visible.filter(text => text === MISSING_TEXT).length;
    return { texts, status: !visible.length ? NOTHING_SHOWN : !absent ? 'Nothing to show: every slice is 0.' : absent === visible.length ? 'Nothing to show: no slice has a value.' : 'Nothing to show: every slice is 0 or missing.' };
  }
  if (labels === 'none') return { texts, status: '' };
  for (let i = 0; i < count; i++) {
    if ((shown && !shown[i]) || state.missing?.[i]) continue;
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

/** Parses a slice's (or bar's) `color=` attribute: a whole number 1–CHART_COLORS, or an error message. */
export function parseSliceColor(raw: string, what: 'slice' | 'bar' | 'segment' | 'series' | 'point' | 'range' = 'slice'): number | string {
  const n = /^\d{1,2}$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  return n >= 1 && n <= CHART_COLORS ? n : `${what} color must be a whole number from 1 to ${CHART_COLORS}`;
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

/* Bar charts (#160): horizontal bars on one shared scale, one row per bar. */

export const MAX_BARS = 24;

export type BarLabels = 'value' | 'none';
export const BAR_LABELS: readonly BarLabels[] = ['value', 'none'];

export type BarState =
  | { kind: 'ok'; values: number[]; missing?: boolean[] }
  | { kind: 'error'; index: number; message: string };

/** Every bar needs a finite number; negative values are allowed (they extend left of zero). A missing one (#547) has no bar. */
export function barState(results: readonly NumberResult[], shown?: readonly boolean[]): BarState {
  const values: number[] = [];
  const absent = results.map((r, i) => r.kind === 'none' && (!shown || shown[i] === true));
  for (const [index, r] of results.entries()) {
    // A bar hidden by show= (#364) is not checked; it is not drawn or listed.
    if ((shown && !shown[index]) || r.kind === 'none') { values.push(0); continue; }
    if (r.kind === 'error') return { kind: 'error', index, message: r.message };
    if (!Number.isFinite(r.value)) return { kind: 'error', index, message: 'a bar value must be a finite number' };
    values.push(r.value);
  }
  return { kind: 'ok', values, ...missingItems(absent, absent.includes(true)) };
}

/**
 * Whether a bar's value (or a stacked bar's total) is only for screen readers. labels=none hides it from sight, except
 * for a missing number (#547), whose empty row would look like 0. labels=value shows a stacked bar's segments instead.
 */
export function barTextHidden(labels: BarLabels | StackLabels, stacked: boolean, text: string): boolean {
  if (labels === 'none') return text !== MISSING_TEXT;
  return stacked && labels === 'value';
}

/** The value text of each bar: the formatted value, — when it is missing (#547), or `⚠ message` on the failing bar. With labels=none the
 * text is still there, visually hidden, so the list stays the text alternative. */
export function barTexts(state: BarState, count: number, format: Format, locale?: string, shown?: readonly boolean[]): string[] {
  const texts = Array.from({ length: count }, () => '');
  if (state.kind === 'error') {
    texts[state.index] = `⚠ ${state.message}`;
    return texts;
  }
  return state.values.map((v, i) => (shown && !shown[i] ? '' : state.missing?.[i] ? MISSING_TEXT : formatNumber(v, format, locale)));
}

/** A nonzero value is drawn at least this wide (of the row), so it doesn't look like 0. */
export const MIN_BAR_WIDTH = 0.005;

/** One bar on the row's unit width: it starts at `x` and is `width` long. `zero` is where 0 is, when some value is below it. */
export type BarLayout = { bars: { x: number; width: number }[]; zero?: number };

/**
 * Places the bars on a scale from min(0, smallest) to `max` (or the largest value, at least 0). Values
 * beyond `max` are clamped to it. All zero (and no `max`) gives empty bars.
 */
export function barLayout(input: readonly number[], max?: number): BarLayout {
  const fixed = max !== undefined && max > 0;
  // Clamp to max first: a huge value must not shrink a tiny max to 0 when everything is scaled below.
  const values = fixed ? input.map(v => Math.min(v, max)) : input;
  // Scale by the largest magnitude first, so values near the numeric limit can't overflow the span.
  const m = Math.max(0, ...values.map(Math.abs), fixed ? max : 0);
  if (m === 0 || !Number.isFinite(m)) return { bars: values.map(() => ({ x: 0, width: 0 })) };
  const scaled = values.map(v => v / m);
  const lo = Math.min(0, ...scaled);
  const hi = fixed ? max / m : Math.max(0, ...scaled);
  const span = hi - lo;
  if (span <= 0) return { bars: values.map(() => ({ x: 0, width: 0 })) };
  const at = (v: number) => (Math.min(Math.max(v, lo), hi) - lo) / span;
  const bars = scaled.map(v => {
    let start = at(Math.min(v, 0));
    let end = at(Math.max(v, 0));
    // A tiny nonzero value still shows a sliver, grown away from zero and kept inside the row.
    if (v !== 0 && end - start < MIN_BAR_WIDTH) {
      if (v > 0) { end = Math.min(1, start + MIN_BAR_WIDTH); start = end - MIN_BAR_WIDTH; }
      else { start = Math.max(0, end - MIN_BAR_WIDTH); end = start + MIN_BAR_WIDTH; }
    }
    return { x: round(start), width: round(end - start) };
  });
  return lo < 0 ? { bars, zero: round(at(0)) } : { bars };
}

/** The SVG for one bar's row (server render): only numbers and fixed class names. */
export function barSvg(bar: { x: number; width: number }, color: number, zero?: number, direction: BarDirection = 'right'): string {
  return stackSvg(bar.width > 0 ? [{ ...bar, color }] : [], zero, direction, false);
}

/* Vertical columns, stacked segments and per-item show (#364). */

/** `right`: horizontal bars (the default); `up`: vertical columns on the same scale. */
export type BarDirection = 'right' | 'up';
export const BAR_DIRECTIONS: readonly BarDirection[] = ['right', 'up'];
/** `sum`: segments add up from 0 (negatives below it); `percent`: each bar is normalized to 100%. */
export type BarStack = 'sum' | 'percent';
export const BAR_STACKS: readonly BarStack[] = ['sum', 'percent'];
/** What a stacked bar shows as text: its total (default), each segment's value, or nothing (screen readers still get it). */
export type StackLabels = 'total' | 'value' | 'none';
export const STACK_LABELS: readonly StackLabels[] = ['total', 'value', 'none'];
/** At most this many segments in a stacked bar (one per chart color). */
export const MAX_SEGMENTS = CHART_COLORS;
/** Bars and segments in one document, all bar charts together: a plain bar counts 1, a stacked bar its segments. */
export const MAX_BAR_ITEMS = 2000;

/** Whether a `show=` result shows its item: only a value of 0 hides it; an error leaves it shown. */
export function shownBy(result: Result | undefined): boolean {
  return result === undefined || result.kind === 'error' || result.value !== 0;
}

/** One rectangle in a bar's unit box, in the chart's direction: `x`/`width` along the value axis map to SVG geometry. */
export function barRect(bar: { x: number; width: number }, direction: BarDirection = 'right'): { x: number; y: number; width: number; height: number } {
  return direction === 'up'
    ? { x: 0.15, y: round(1 - bar.x - bar.width), width: 0.7, height: bar.width }
    : { x: bar.x, y: 0.15, width: bar.width, height: 0.7 };
}

/** The zero line in a bar's unit box. */
export function zeroLine(zero: number, direction: BarDirection = 'right'): { x1: number; x2: number; y1: number; y2: number } {
  return direction === 'up' ? { x1: 0, x2: 1, y1: round(1 - zero), y2: round(1 - zero) } : { x1: zero, x2: zero, y1: 0, y2: 1 };
}

/** The SVG for one (stacked) bar (server render): only numbers and fixed class names. */
export function stackSvg(parts: readonly { x: number; width: number; color: number }[], zero: number | undefined, direction: BarDirection = 'right', segments = true): string {
  const rects = parts.filter(p => p.width > 0).map(p => {
    const r = barRect(p, direction);
    return `<rect class="active-chart-bar${segments ? ' active-chart-segment' : ''} active-chart-c${p.color}" x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}"></rect>`;
  }).join('');
  const z = zero !== undefined ? zeroLine(zero, direction) : undefined;
  const axis = z ? `<line class="active-bar-zero" x1="${z.x1}" x2="${z.x2}" y1="${z.y1}" y2="${z.y2}"></line>` : '';
  return `<svg class="active-bar-svg" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" focusable="false">${rects}${axis}</svg>`;
}

/** Lays out only the shown bars (all of them without `shown`); a hidden bar has no layout. */
export function shownBarLayout(values: readonly number[], max: number | undefined, shown?: readonly boolean[]): { bars: ({ x: number; width: number } | undefined)[]; zero?: number } {
  const keep = values.map((_, i) => !shown || shown[i] === true);
  const layout = barLayout(values.filter((_, i) => keep[i]), max);
  let next = 0;
  const bars = keep.map(k => (k ? layout.bars[next++] : undefined));
  return layout.zero !== undefined ? { bars, zero: layout.zero } : { bars };
}

/** A stacked chart's values, `[bar][segment]`; hidden items are 0. An error names the bar and segment. */
export type StackState =
  | { kind: 'ok'; values: number[][]; missing?: boolean[][] }
  | { kind: 'error'; bar: number; segment: number; message: string };

/**
 * Checks a stacked chart: every shown segment needs a finite number, and with `percent` one of 0 or more. `shown[b][s]`
 * says whether segment s of bar b is shown (the bar's and the segment's own show= together); hidden ones are not checked.
 * A missing segment (#547) is not drawn, and the shares of `percent` are of the segments that are there.
 */
export function stackState(results: readonly (readonly NumberResult[])[], shown: readonly (readonly boolean[])[], stack: BarStack): StackState {
  const values: number[][] = [];
  const absent = results.map((row, b) => row.map((r, s) => r.kind === 'none' && shown[b]?.[s] === true));
  for (const [bar, row] of results.entries()) {
    const out: number[] = [];
    for (const [segment, r] of row.entries()) {
      if (!shown[bar]?.[segment] || r.kind === 'none') { out.push(0); continue; }
      if (r.kind === 'error') return { kind: 'error', bar, segment, message: r.message };
      if (!Number.isFinite(r.value)) return { kind: 'error', bar, segment, message: 'a segment value must be a finite number' };
      if (stack === 'percent' && r.value < 0) return { kind: 'error', bar, segment, message: `stack=percent needs values of 0 or more (got ${r.value})` };
      out.push(r.value);
    }
    values.push(out);
  }
  return { kind: 'ok', values, ...missingItems(absent, absent.some(row => row.includes(true))) };
}

/** One drawn segment: where it starts and how long it is on the unit scale, and which segment it is. */
export type StackPart = { segment: number; x: number; width: number };
export type StackLayout = { bars: StackPart[][]; zero?: number };

/**
 * Stacked bars on one scale. `sum`: positive segments stack up from 0 and negative ones down from 0, on a scale from
 * min(0, lowest stack) to the highest stack, or to `max`, where a stack is cut. `percent`: each bar fills the scale,
 * split by its segments' shares; an all-zero bar is empty. Hidden segments (and every segment of a hidden bar) aren't drawn.
 */
export function stackLayout(values: readonly (readonly number[])[], shown: readonly (readonly boolean[])[], stack: BarStack, max?: number): StackLayout {
  const visible = (b: number, s: number) => shown[b]?.[s] === true;
  const parts = (edges: (b: number) => { segment: number; from: number; to: number }[], at: (v: number) => number) =>
    values.map((_, b) => edges(b).flatMap(({ segment, from, to }) => {
      const start = round(at(from)), end = round(at(to));
      return end > start ? [{ segment, x: start, width: round(end - start) }] : [];
    }));
  if (stack === 'percent') {
    const edges = (b: number) => {
      const row = values[b]!.map((v, s) => (visible(b, s) ? v : 0));
      // Scale by the bar's largest value first, so values near the numeric limit can't overflow the total.
      const m = Math.max(0, ...row);
      if (!(m > 0) || !Number.isFinite(m)) return [];
      const scaled = row.map(v => v / m);
      const total = scaled.reduce((a, c) => a + c, 0);
      let acc = 0;
      return scaled.map((v, segment) => ({ segment, from: acc / total, to: (acc += v) / total }));
    };
    return { bars: parts(edges, v => Math.min(Math.max(v, 0), 1)) };
  }
  const fixed = max !== undefined && max > 0;
  // A segment above max is cut at max anyway; clamping first keeps a tiny max from underflowing below.
  const clamped = values.map((row, b) => row.map((v, s) => (visible(b, s) ? (fixed ? Math.min(v, max) : v) : 0)));
  const m = Math.max(0, ...clamped.flat().map(Math.abs), fixed ? max : 0);
  if (m === 0 || !Number.isFinite(m)) return { bars: values.map(() => []) };
  const scaled = clamped.map(row => row.map(v => v / m));
  const ups = scaled.map(row => row.reduce((a, v) => a + Math.max(v, 0), 0));
  const downs = scaled.map(row => row.reduce((a, v) => a + Math.min(v, 0), 0));
  const lo = Math.min(0, ...downs);
  const hi = fixed ? max / m : Math.max(0, ...ups);
  const span = hi - lo;
  if (!(span > 0)) return { bars: values.map(() => []) };
  const at = (v: number) => (Math.min(Math.max(v, lo), hi) - lo) / span;
  const edges = (b: number) => {
    let up = 0, down = 0;
    return scaled[b]!.map((v, segment) => v >= 0
      ? { segment, from: up, to: (up += v) }
      : { segment, from: (down += v), to: down - v });
  };
  const bars = parts(edges, at);
  return lo < 0 ? { bars, zero: round(at(0)) } : { bars };
}

/** A stacked chart's texts: per bar, its total (or `⚠ …` on the failing bar), and per segment its part of the text alternative. */
export type StackTexts = { totals: string[]; parts: string[][] };

/**
 * The texts of a stacked chart, formatted with the chart's format: each bar's total, and each segment's part of the bar's
 * text alternative ("Contributed 70,000", then ", Growth 45,000" …; with `percent` also its share, "(55%)"). Hidden items
 * have no text, and a total too large for a number is empty. A missing segment (#547) reads "Growth —", and so does its
 * bar's total: as in Calc, a sum with a missing part is missing. On an error, the failing bar's total is `⚠ segment: message` and every other text is empty.
 */
export function stackTexts(state: StackState, shown: readonly (readonly boolean[])[], labels: readonly string[], stack: BarStack, format: Format, locale?: string): StackTexts {
  const count = shown.length;
  const totals = Array.from({ length: count }, () => '');
  const parts = shown.map(row => row.map(() => ''));
  if (state.kind === 'error') {
    totals[state.bar] = `⚠ ${labels[state.segment] ?? ''}: ${state.message}`;
    return { totals, parts };
  }
  for (let b = 0; b < count; b++) {
    const row = state.values[b] ?? [];
    const visible = row.map((_, s) => shown[b]?.[s] === true);
    // A bar with nothing shown (hidden itself, or every segment hidden) has no text.
    if (!visible.some(Boolean)) continue;
    const m = Math.max(0, ...row.map(Math.abs));
    const total = m > 0 ? row.reduce((a, v, s) => a + (visible[s] ? v / m : 0), 0) : 0;
    // A total beyond the largest number (two segments of 1e308) is left out rather than shown as ∞ (#372); the
    // segments still lay out, and their parts still give each value.
    const sum = total * m;
    const absent = state.missing?.[b];
    totals[b] = absent?.includes(true) ? MISSING_TEXT : Number.isFinite(sum) ? formatNumber(sum, format, locale) : '';
    let first = true;
    row.forEach((v, s) => {
      if (!visible[s]) return;
      const share = stack === 'percent' && !absent?.[s] ? ` (${formatNumber(total > 0 ? v / m / total : 0, { kind: 'percent', digits: 0 }, locale)})` : '';
      parts[b]![s] = `${first ? '' : ', '}${labels[s] ?? ''} ${absent?.[s] ? MISSING_TEXT : formatNumber(v, format, locale)}${share}`;
      first = false;
    });
  }
  return { totals, parts };
}
