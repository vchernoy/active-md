import { formatNumber, parseFormat, type Format, type Result, type RowsEnd, type RowsResult } from '@vchernoy/calc';
import { NOTHING_SHOWN, barState, barTexts, shownBarLayout, sliceColor, stackLayout, stackState, stackTexts, type BarStack, type StackLabels, type BarLabels } from './chart.js';

/**
 * Generated rows (#365): `from` / `next` / `until` / `limit` / `every` on `:::table` and `:::bars`
 * (and later `:::line`). Shared by the server render and the browser runtime, so both build the
 * same rows from the same results. Pure: results in, a neutral element tree and texts out. The
 * trees hold only fixed tag names, fixed class names, numbers and text: no document markup.
 */

/** The largest `limit`: rows one generator may make. */
export const MAX_ROWS = 200;
/** Columns of one generated table. */
export const MAX_COLUMNS = 12;
/** Cells of all generated tables of a document together: each counts its shown-row capacity times its columns. */
export const MAX_TABLE_CELLS = 4000;
/** The attributes that make a container generate its rows. */
export const GENERATOR_KEYS: readonly string[] = ['from', 'next', 'until', 'limit', 'every'];

/** The most rows `every` can show out of `limit`: rows 0, every, 2·every, …, plus the last. A constant, for budgets. */
export function rowCapacity(limit: number, every: number): number {
  return Math.min(limit, Math.ceil(limit / every) + 1);
}

/** The text under a generated control: an error that stopped the rows, or that `until` was never reached. Empty when neither. */
export function rowsStatus(end: RowsEnd, limit: number, hasUntil: boolean): string {
  if (end.kind === 'error') return `⚠ ${end.part}${end.part === 'from' ? '' : `, row ${end.row + 1}`}: ${end.message}`;
  if (end.kind === 'max' && hasUntil) return `Stopped at limit=${limit} rows; until was not reached.`;
  return '';
}

/**
 * A neutral element: tag, hast-style property names (`className`, `dataActiveColor`, `ariaHidden`)
 * and children. The plugin turns it into hast, the runtime into DOM nodes, so both produce the same HTML.
 */
export type Piece = { tag: string; props?: Record<string, string | string[] | true>; children?: (Piece | string)[] };

/** The HTML attribute name of a hast-style property name. */
export function attributeName(prop: string): string {
  if (prop === 'className') return 'class';
  if (prop === 'tabIndex') return 'tabindex';
  return /^(data|aria)[A-Z]/.test(prop) ? prop.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`) : prop.toLowerCase();
}

const span = (className: string[], text: string, extra: Record<string, string | true> = {}): Piece => ({ tag: 'span', props: { className, ...extra }, children: [text] });
const shown = (r: Result | undefined) => r === undefined || r.kind === 'error' || r.value !== 0;

/* Tables. */

export type GeneratedTable = { rows: Piece[]; status: string; errors: { column: number; row: number; message: string }[] };

/** The `<tr>` of each shown row: the first column is the row's header cell. An error cell shows `⚠ message`. */
export function generatedTable(result: RowsResult, formats: readonly Format[], locale: string | undefined, limit: number, hasUntil: boolean): GeneratedTable {
  const errors: GeneratedTable['errors'] = [];
  const rows = result.cells.map((cells, r): Piece => ({
    tag: 'tr',
    children: cells.map((cell, c): Piece => {
      if (cell.kind === 'error' && !errors.some(e => e.column === c)) errors.push({ column: c, row: result.shown[r]!, message: cell.message });
      const text = cell.kind === 'value' ? formatNumber(cell.value, formats[c] ?? { kind: 'auto' }, locale) : `⚠ ${cell.message}`;
      return { tag: c === 0 ? 'th' : 'td', props: { ...(c === 0 ? { scope: 'row' } : {}), ...(cell.kind === 'error' ? { className: ['active-error'] } : {}) }, children: [text] };
    }),
  }));
  return { rows, status: rowsStatus(result.end, limit, hasUntil), errors };
}

/* Bar labels: plain text with {{expr | fmt}} placeholders, filled in for each row. */

export type LabelPart = string | { expression: string; format?: string };

/** Checks a label template from the page (`data-active-row-label`): a JSON list of text and placeholders. */
export function parseLabelTemplate(raw: string | undefined): LabelPart[] | undefined {
  if (typeof raw !== 'string' || raw.length > 10_000) return undefined;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return undefined; }
  if (!Array.isArray(value) || value.length > 64) return undefined;
  const ok = value.every(p => typeof p === 'string' || (typeof p === 'object' && p !== null && !Array.isArray(p)
    && typeof (p as { expression?: unknown }).expression === 'string'
    && ((p as { format?: unknown }).format === undefined || typeof (p as { format?: unknown }).format === 'string')
    && Object.keys(p).every(k => k === 'expression' || k === 'format')));
  return ok ? value as LabelPart[] : undefined;
}

/** A row's label: the text with each placeholder's formatted value, or the first placeholder's error. */
export function labelText(parts: readonly LabelPart[], results: readonly Result[], locale: string | undefined): { text: string; error?: string } {
  let text = '', i = 0;
  for (const part of parts) {
    if (typeof part === 'string') { text += part; continue; }
    const r = results[i++] ?? { kind: 'error', message: 'invalid expression' };
    if (r.kind === 'error') return { text: `⚠ ${r.message}`, error: r.message };
    const parsed = parseFormat(part.format);
    text += formatNumber(r.value, typeof parsed === 'string' ? { kind: 'auto' } : parsed, locale);
  }
  return { text };
}

/* Generated bars. */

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

/** The expressions evaluated for each shown row, in a fixed order: values, then show conditions, then label placeholders. */
export function barsCells(t: BarsTemplate): string[] {
  const values = t.segments ? t.segments.map(s => s.value) : [t.value ?? ''];
  const shows = [...(t.show !== undefined ? [t.show] : []), ...(t.segments ?? []).flatMap(s => (s.show !== undefined ? [s.show] : []))];
  const labels = t.label.flatMap(p => (typeof p === 'string' ? [] : [p.expression]));
  return [...values, ...shows, ...labels];
}

export type BarsOptions = { stack: BarStack; labels: BarLabels | StackLabels; format: Format; locale: string | undefined; max: number | undefined; limit: number; hasUntil: boolean };

export type GeneratedBars = {
  /** One `<li>` per shown row, as a written chart's rows. */
  items: Piece[];
  /** `data-active-bar-values` for the server's SVG, when every value is good. */
  values?: string;
  /** Each bar's drawing (absent when hidden or nothing is drawn), and the zero line. */
  tracks: ({ x: number; width: number; color: number }[] | undefined)[];
  zero?: number;
  /** Per segment: whether its legend entry shows (it is shown in some bar). */
  key: boolean[];
  status: string;
  /** No row is visible, so the chart's list is hidden. */
  empty: boolean;
  /** The first problem, for the render's diagnostics: in a value (`segment` or -1), a show= (`show`), or a label. */
  problem?: { row: number; label: string; message: string; where: 'value' | 'show' | 'label'; segment: number };
};

/**
 * Builds a generated chart's rows from the generator's result. Values, show= and labels come from
 * `result.cells` in `barsCells` order. Hidden bars and segments, errors and texts follow the
 * written charts' rules (#160, #364).
 */
export function generatedBars(t: BarsTemplate, result: RowsResult, o: BarsOptions): GeneratedBars {
  const segs = t.segments;
  const nValues = segs ? segs.length : 1;
  const segShowAt: (number | undefined)[] = [];
  let next = nValues + (t.show !== undefined ? 1 : 0);
  for (const s of segs ?? []) segShowAt.push(s.show !== undefined ? next++ : undefined);
  const labelAt = next;
  const barShowAt = t.show !== undefined ? nValues : undefined;
  const status = rowsStatus(result.end, o.limit, o.hasUntil);
  const rows = result.cells.map(cells => {
    const label = labelText(t.label, cells.slice(labelAt), o.locale);
    const barShow = barShowAt !== undefined ? cells[barShowAt] : undefined;
    const segShows = segShowAt.map(i => (i !== undefined ? cells[i] : undefined));
    return { cells, label, barShow, segShows };
  });
  let problem: GeneratedBars['problem'];
  const note = (p: NonNullable<GeneratedBars['problem']>) => { problem ??= p; };
  rows.forEach((row, b) => {
    if (row.label.error !== undefined) note({ row: result.shown[b]!, label: row.label.text, message: row.label.error, where: 'label', segment: -1 });
  });
  if (!segs) {
    const visible = rows.map(row => shown(row.barShow));
    const state = barState(rows.map(row => row.cells[0]!), visible);
    const texts = barTexts(state, rows.length, o.format, o.locale, visible);
    const layout = state.kind === 'ok' ? shownBarLayout(state.values, o.max, visible) : undefined;
    const color = sliceColor(0, t.color);
    rows.forEach((row, b) => { if (row.barShow?.kind === 'error') note({ row: result.shown[b]!, label: row.label.text, message: row.barShow.message, where: 'show', segment: -1 }); });
    if (state.kind === 'error') problem = { row: result.shown[state.index]!, label: rows[state.index]!.label.text, message: state.message, where: 'value', segment: -1 };
    const items = rows.map((row, i): Piece => {
      const failed = state.kind === 'error' && state.index === i;
      const showProblem = !failed && row.barShow?.kind === 'error' ? `show: ${row.barShow.message}` : undefined;
      return {
        tag: 'li', props: { className: ['active-chart-item'], dataActiveBarColor: String(color), ...(visible[i] ? {} : { hidden: true }) }, children: [
          span(['active-chart-label', ...(row.label.error !== undefined ? ['active-error'] : [])], row.label.text),
          { tag: 'span', props: { className: ['active-bar-track'] } },
          span(['active-chart-share', ...(failed || showProblem ? ['active-error'] : o.labels === 'none' ? ['active-visually-hidden'] : [])], showProblem ? `⚠ ${showProblem}` : texts[i]!),
        ],
      };
    });
    const tracks = rows.map((_, i) => { const bar = layout?.bars[i]; return bar ? [{ ...bar, color }] : undefined; });
    const empty = !visible.some(Boolean);
    return { items, ...(state.kind === 'ok' ? { values: state.values.join(',') } : {}), tracks, ...(layout?.zero !== undefined ? { zero: layout.zero } : {}), key: [], empty, status: status || (empty ? NOTHING_SHOWN : ''), ...(problem ? { problem } : {}) };
  }
  const names = segs.map(s => s.label);
  const colors = segs.map((s, i) => sliceColor(i, s.color));
  const visible = rows.map(row => row.segShows.map(r => shown(row.barShow) && shown(r)));
  const state = stackState(rows.map(row => row.cells.slice(0, nValues)), visible, o.stack);
  const texts = stackTexts(state, visible, names, o.stack, o.format, o.locale);
  const layout = state.kind === 'ok' ? stackLayout(state.values, visible, o.stack, o.max) : undefined;
  rows.forEach((row, b) => {
    if (row.barShow?.kind === 'error') note({ row: result.shown[b]!, label: row.label.text, message: row.barShow.message, where: 'show', segment: -1 });
    row.segShows.forEach((r, s) => { if (r?.kind === 'error') note({ row: result.shown[b]!, label: row.label.text, message: r.message, where: 'show', segment: s }); });
  });
  if (state.kind === 'error') problem = { row: result.shown[state.bar]!, label: rows[state.bar]!.label.text, message: state.message, where: 'value', segment: state.segment };
  const rowShown = visible.map((row, b) => row.some(Boolean) || rows[b]!.barShow?.kind === 'error');
  const items = rows.map((row, b): Piece => {
    const failed = state.kind === 'error' && state.bar === b;
    const segError = row.segShows.findIndex(r => r?.kind === 'error');
    const showProblem = failed ? undefined : row.barShow?.kind === 'error' ? `show: ${row.barShow.message}` : segError >= 0 ? `${names[segError]}: show: ${(row.segShows[segError] as { message: string }).message}` : undefined;
    return {
      tag: 'li', props: { className: ['active-chart-item'], ...(rowShown[b] ? {} : { hidden: true }) }, children: [
        { tag: 'span', props: { className: ['active-chart-label', ...(row.label.error !== undefined ? ['active-error'] : [])] }, children: [row.label.text, span(['active-visually-hidden'], ': ')] },
        { tag: 'span', props: { className: ['active-bar-track'] } },
        { tag: 'span', props: { className: ['active-bar-parts', ...(o.labels === 'value' ? [] : ['active-visually-hidden'])] }, children: segs.map((_, s) => span(['active-bar-part'], texts.parts[b]![s]!, {
          dataActiveColor: String(colors[s]), ...(shown(row.segShows[s]) ? {} : { hidden: true }),
        })) },
        span(['active-visually-hidden'], '; total ', state.kind === 'ok' && rowShown[b] && !showProblem && !texts.totals[b] ? { hidden: true } : {}),
        span(['active-chart-share', ...(failed || showProblem ? ['active-error'] : o.labels === 'total' ? [] : ['active-visually-hidden'])], showProblem ? `⚠ ${showProblem}` : texts.totals[b]!),
      ],
    };
  });
  const tracks = rows.map((row, b) => (layout && shown(row.barShow) ? layout.bars[b]!.map(part => ({ ...part, color: colors[part.segment]! })) : undefined));
  const empty = !rowShown.some(Boolean);
  return {
    items, ...(state.kind === 'ok' ? { values: state.values.map(r => r.join(',')).join(';') } : {}), tracks, ...(layout?.zero !== undefined ? { zero: layout.zero } : {}),
    key: segs.map((_, s) => visible.some(r => r[s])), empty, status: status || (empty ? NOTHING_SHOWN : ''), ...(problem ? { problem } : {}),
  };
}
