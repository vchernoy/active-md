import { axisFormat, MAX_STRING_RESULT_BYTES, utf8Bytes, formatNumber, parseFormat, type DisplayResult, type Format, type Result, type RowsEnd, type RowsResult, type ScalarResult } from '@vchernoy/calc';
import { MISSING_TEXT, NOTHING_SHOWN, barState, barTextHidden, barTexts, shownBarLayout, shownBy, sliceColor, stackLayout, stackState, stackTexts, type BarStack, type NumberResult, type StackLabels, type BarLabels } from './chart.js';

/**
 * Generated rows (#365): `from` / `next` (or `rows`, #517) / `until` / `limit` / `every` on
 * `:::table`, `:::bars` and `:::line`. Shared by the server render and the browser runtime, so both build the
 * same rows from the same results. Pure: results in, a neutral element tree and texts out. The
 * trees hold only fixed tag names, fixed class names, numbers and text: no document markup.
 */

/** The largest `limit`: rows one generator may make. */
export const MAX_ROWS = 200;
/** Columns of one generated table. */
export const MAX_COLUMNS = 12;
/** Cells of all generated tables of a document together: each counts its shown-row capacity times its columns (tone conditions and a sort key included). */
export const MAX_TABLE_CELLS = 4000;
/** The attributes that make a container generate its rows. */
export const GENERATOR_KEYS: readonly string[] = ['from', 'next', 'rows', 'until', 'limit', 'every'];

/** A generator's expressions as written: `from` and `next`, or `rows` (#517) after an optional `from`. */
export type RowsSource = { from: string; next: string; rows?: undefined } | { from?: string; rows: string; next?: undefined };

/** A generated control's attributes, checked (#365, #517). */
export type Generator = RowsSource & { until?: string; limit: number; every: number };

/** The source part of a calc `RowsSpec`, without undefined keys. */
export function rowsSource(g: RowsSource): RowsSource {
  return g.rows !== undefined ? { ...(g.from !== undefined ? { from: g.from } : {}), rows: g.rows } : { from: g.from, next: g.next };
}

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

export const STRING_OUTPUT_LIMIT = 'document exceeds 256 KiB of Calc text';

/** Bound retained Calc text across the document, including repeats. Each live view replaces
 * its previous contribution. Numeric values, error messages and author prose are separate. */
export class StringOutput {
  private used = 0;
  private readonly sizes = new WeakMap<object, number>();

  get retainedBytes(): number { return this.used; }

  release(view: object): void {
    this.used -= this.sizes.get(view) ?? 0;
    this.sizes.delete(view);
  }

  /** `copies`: how many times the page repeats the text, when other text is built from it (a stacked chart's segment names). */
  accept(result: DisplayResult, view?: object, copies?: number): DisplayResult;
  accept(result: ScalarResult, view?: object, copies?: number): ScalarResult;
  accept(result: ScalarResult, view?: object, copies = 1): ScalarResult {
    if (result.kind !== 'string') return result;
    // HTML parsing normalises line endings and cannot represent a literal NUL.
    const value = result.value.replace(/\r\n?/g, '\n').replace(/\0/g, '\ufffd');
    const bytes = utf8Bytes(value) * copies;
    if (this.used + bytes > MAX_STRING_RESULT_BYTES) return { kind: 'error', message: STRING_OUTPUT_LIMIT };
    this.used += bytes;
    if (view) this.sizes.set(view, (this.sizes.get(view) ?? 0) + bytes);
    return { kind: 'string', value };
  }
}

/* Tables. */

/** The most characters (Unicode scalar values) of a column's `prefix` or `suffix` (#607). */
export const MAX_UNIT_LENGTH = 16;

/** The literal texts around a numeric column's cells: `prefix` and `suffix` on `::col` (#607). */
export type CellUnits = { prefix?: string; suffix?: string };

/**
 * A `prefix` or `suffix` as the page carries it: literal text, absent when empty or whitespace-only (spaces inside
 * a text are kept: `suffix=" %"`). Line endings are written as HTML parsing leaves them, so the text the server
 * renders and the text the runtime reads back from `data-active-cell-prefix` / `-suffix` are the same.
 */
export function unitText(raw: string | null | undefined): string | undefined {
  return raw?.trim() ? raw.replace(/\r\n?/g, '\n') : undefined;
}

/** Whether a unit text is within MAX_UNIT_LENGTH characters. An astral character is one character. */
export function unitFits(text: string): boolean {
  return text.length <= 2 * MAX_UNIT_LENGTH && [...text].length <= MAX_UNIT_LENGTH;
}

/** A column's units from its two texts; the runtime reads them from the header cell. A text the renderer refuses is dropped. */
export function cellUnits(prefix: string | null | undefined, suffix: string | null | undefined): CellUnits | undefined {
  const p = unitText(prefix), s = unitText(suffix);
  const units: CellUnits = { ...(p !== undefined && unitFits(p) ? { prefix: p } : {}), ...(s !== undefined && unitFits(s) ? { suffix: s } : {}) };
  return units.prefix !== undefined || units.suffix !== undefined ? units : undefined;
}

/**
 * The text of a numeric table cell: prefix + formatted number + suffix (#607). The one place that joins them, for
 * the server render and the runtime alike.
 *
 * A negative number keeps its sign in front of the prefix: `-$1,234`, not `$-1,234`. The sign is whatever the
 * format writes before the same number without a sign: `-` or `−` (U+2212), with the direction mark an RTL locale
 * puts around it (fa-IR writes LRM `−`, ar-EG ALM `-`, ps LRM `-` LRM). That whole lead moves, in logical order.
 * Where a locale writes the sign inside the text (Swahili compact `elfu -1.2`, Anii percent `% -12`), there is
 * no lead and the text is left as the locale wrote it, between the prefix and the suffix. So a sign is never
 * doubled or lost, and a value that shows no sign (`-0.004` as `0.00`) gets none here.
 */
export function cellText(value: number, format: Format, locale: string | undefined, units?: CellUnits): string {
  const text = formatNumber(value, format, locale);
  if (!units) return text;
  const { prefix = '', suffix = '' } = units;
  if (prefix && value < 0) {
    const unsigned = formatNumber(-value, format, locale);
    const lead = text.length - unsigned.length;
    if (lead > 0 && text.endsWith(unsigned)) return text.slice(0, lead) + prefix + unsigned + suffix;
  }
  return prefix + text + suffix;
}

/** The conditions over `row` that color a column's cells: `good` and `bad` on `::col` (#605), as on `:value` (#170). */
export type CellTone = { good?: string; bad?: string };
const TONES = ['bad', 'good'] as const;

/** The tone conditions of a table's columns as cell expressions, which follow the column values: per column, bad and then good. */
export function toneCells(tones: readonly (CellTone | undefined)[]): string[] {
  return tones.flatMap(tone => TONES.flatMap(key => tone?.[key] ?? []));
}

/** `errors`: the first problem of each column, and of each of its tone conditions (`tone`). */
export type GeneratedTable = { rows: Piece[]; status: string; errors: { column: number; row: number; message: string; tone?: 'good' | 'bad' }[] };

/**
 * Build each `<tr>` with a row header first. An error cell shows `⚠ message` and a missing number (#547) —, without
 * the column's units; a string cell has none either. With tones (one entry per column), the results of `toneCells` follow the columns';
 * bad wins over good, and an error in either condition, or a missing number, gives no tone, as on `:value`. With order, the final cell of
 * each result is a hidden numeric key.
 */
export function generatedTable(result: RowsResult<ScalarResult>, formats: readonly Format[], locale: string | undefined, limit: number, hasUntil: boolean, order?: 'asc' | 'desc', output = new StringOutput(), view?: object, units?: readonly (CellUnits | undefined)[], tones?: readonly (CellTone | undefined)[]): GeneratedTable {
  const errors: GeneratedTable['errors'] = [];
  const note = (error: GeneratedTable['errors'][number]) => { if (!errors.some(e => e.column === error.column && e.tone === error.tone)) errors.push(error); };
  let next = tones?.length ?? 0;
  const toneAt = tones?.map(tone => TONES.flatMap(key => (tone?.[key] !== undefined ? [{ key, at: next++ }] : [])));
  /** A cell's tone from its column's conditions, both checked. */
  const toneOf = (cells: readonly ScalarResult[], column: number, row: number): 'good' | 'bad' | undefined => {
    const checked = (toneAt?.[column] ?? []).map(({ key, at }) => ({ key, r: cells[at]! }));
    for (const { key, r } of checked) if (r.kind === 'error') note({ column, row, message: r.message, tone: key });
    if (checked.some(({ r }) => r.kind !== 'value')) return undefined;
    return checked.find(({ r }) => r.kind === 'value' && r.value !== 0)?.key;
  };
  const rows = result.cells.map((cells, r): Piece => ({
    tag: 'tr',
    children: (tones ? cells.slice(0, tones.length) : order ? cells.slice(0, -1) : cells).map((raw, c): Piece => {
      const cell = output.accept(raw, view);
      if (cell.kind === 'error') note({ column: c, row: result.shown[r]!, message: cell.message });
      const checked = toneOf(cells, c, result.shown[r]!);
      const tone = cell.kind === 'none' ? undefined : checked;
      const text = cell.kind === 'string' ? cell.value : cell.kind === 'value' ? cellText(cell.value, formats[c] ?? { kind: 'auto' }, locale, units?.[c]) : cell.kind === 'none' ? MISSING_TEXT : `⚠ ${cell.message}`;
      return { tag: c === 0 ? 'th' : 'td', props: { ...(cell.kind === 'string' ? { dir: 'auto' } : {}), ...(c === 0 ? { scope: 'row' } : {}), ...(cell.kind === 'error' ? { className: ['active-error', ...(cell.message === STRING_OUTPUT_LIMIT ? ['active-text-limit'] : [])] } : tone ? { className: [`active-tone-${tone}`] } : {}) }, children: [text] };
    }),
  }));
  const status = rowsStatus(result.end, limit, hasUntil);
  if (!order) return { rows, status, errors };

  // Sort whole displayed rows only. Preserve source positions in diagnostics and on ties in either direction.
  const keyed = [];
  for (const [i, cells] of result.cells.entries()) {
    const key = cells[cells.length - 1]!;
    if (key.kind !== 'value') {
      const row = result.shown[i]!;
      const message = key.kind === 'error' ? key.message : 'sortBy needs a number';
      errors.push({ column: cells.length - 1, row, message });
      return { rows, status: [status, `⚠ sortBy, row ${row + 1}: ${message}`].filter(Boolean).join(' '), errors };
    }
    keyed.push({ key: key.value, row: rows[i]! });
  }
  keyed.sort((a, b) => order === 'asc' ? a.key - b.key : b.key - a.key);
  return { rows: keyed.map(k => k.row), status, errors };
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

/** A row's label: its text, and the same text as markup. */
export type RowLabel = { text: string; content: (Piece | string)[]; error?: string };

/**
 * A row's label: the text with each placeholder's formatted number or string, — for a missing number (#547), or the
 * first placeholder's error.
 * A string (#605) is plain text in a `dir=auto` span of its own, as in `:value`, and counts toward `output`.
 */
export function labelText(parts: readonly LabelPart[], results: readonly ScalarResult[], locale: string | undefined, output = new StringOutput(), view?: object): RowLabel {
  const content: RowLabel['content'] = [];
  const fail = (error: string): RowLabel => ({ text: `⚠ ${error}`, content: [`⚠ ${error}`], error });
  const add = (value: string) => {
    const last = content.length - 1;
    if (typeof content[last] === 'string') content[last] += value;
    else if (value) content.push(value);
  };
  let text = '', i = 0;
  for (const part of parts) {
    if (typeof part === 'string') { text += part; add(part); continue; }
    const raw = results[i++] ?? { kind: 'error', message: 'invalid expression' };
    if (raw.kind === 'string' && part.format !== undefined) return fail('format requires a number');
    const r = output.accept(raw, view);
    if (r.kind === 'error') return fail(r.message);
    if (r.kind === 'string') {
      text += r.value;
      content.push({ tag: 'span', props: { dir: 'auto' }, children: [r.value] });
      continue;
    }
    const parsed = parseFormat(part.format);
    const number = r.kind === 'none' ? MISSING_TEXT : formatNumber(r.value, typeof parsed === 'string' ? { kind: 'auto' } : parsed, locale);
    text += number;
    add(number);
  }
  return { text, content };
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
 * Builds a generated chart's rows from the generator's result. Labels, values and show= come from
 * `result.cells` in `barsCells` order. Hidden bars and segments, errors and texts follow the
 * written charts' rules (#160, #364).
 */
export function generatedBars(t: BarsTemplate, result: RowsResult<ScalarResult>, o: BarsOptions, output = new StringOutput(), view?: object): GeneratedBars {
  const segs = t.segments;
  const nValues = segs ? segs.length : 1;
  const segShowAt: (number | undefined)[] = [];
  let next = nValues + (t.show !== undefined ? 1 : 0);
  for (const s of segs ?? []) segShowAt.push(s.show !== undefined ? next++ : undefined);
  const labelCells = barsLabelCells(t);
  const barShowAt = t.show !== undefined ? nValues : undefined;
  const status = rowsStatus(result.end, o.limit, o.hasUntil);
  const rows = result.cells.map(all => {
    const label = labelText(t.label, all.slice(0, labelCells), o.locale, output, view);
    // Only the label cells were compiled for display, so the others are numbers or errors, and only a value may be missing.
    const cells = all.slice(labelCells) as NumberResult[];
    const showAt = (i: number | undefined) => (i !== undefined ? cells[i] as Result : undefined);
    const barShow = showAt(barShowAt);
    const segShows = segShowAt.map(showAt);
    return { cells, label, barShow, segShows };
  });
  const labelClass = (label: RowLabel) => ['active-chart-label', ...(label.error !== undefined ? ['active-error'] : []), ...(label.error === STRING_OUTPUT_LIMIT ? ['active-text-limit'] : [])];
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
          { tag: 'span', props: { className: labelClass(row.label) }, children: row.label.content },
          { tag: 'span', props: { className: ['active-bar-track'] } },
          span(['active-chart-share', ...(failed || showProblem ? ['active-error'] : barTextHidden(o.labels, false, texts[i]!) ? ['active-visually-hidden'] : [])], showProblem ? `⚠ ${showProblem}` : texts[i]!),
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
        { tag: 'span', props: { className: labelClass(row.label) }, children: [...row.label.content, span(['active-visually-hidden'], ': ')] },
        { tag: 'span', props: { className: ['active-bar-track'] } },
        { tag: 'span', props: { className: ['active-bar-parts', ...(o.labels === 'value' ? [] : ['active-visually-hidden'])] }, children: segs.map((_, s) => span(['active-bar-part'], texts.parts[b]![s]!, {
          dataActiveColor: String(colors[s]), ...(shown(row.segShows[s]) ? {} : { hidden: true }),
        })) },
        span(['active-visually-hidden'], '; total ', state.kind === 'ok' && rowShown[b] && !showProblem && !texts.totals[b] ? { hidden: true } : {}),
        span(['active-chart-share', ...(failed || showProblem ? ['active-error'] : barTextHidden(o.labels, true, texts.totals[b]!) ? ['active-visually-hidden'] : [])], showProblem ? `⚠ ${showProblem}` : texts.totals[b]!),
      ],
    };
  });
  const tracks = rows.map((_, b) => (layout && rowShown[b] ? layout.bars[b]!.map(part => ({ ...part, color: colors[part.segment]! })) : undefined));
  const empty = !rowShown.some(Boolean);
  return {
    items, ...(state.kind === 'ok' ? { values: state.values.map(r => r.join(',')).join(';') } : {}), tracks, ...(layout?.zero !== undefined ? { zero: layout.zero } : {}),
    key: segs.map((_, s) => visible.some(r => r[s])), empty, status: status || (empty ? NOTHING_SHOWN : ''), ...(problem ? { problem } : {}),
  };
}

/* Generated line charts (#365): one line per ::series over the generated rows. */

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

const clean = (n: number) => { const r = Number(n.toPrecision(12)); return Object.is(r, -0) ? 0 : r; };
const round4 = (n: number) => { const r = Math.round(n * 1e4) / 1e4; return Object.is(r, -0) ? 0 : r; };

/**
 * The smallest tick step a format can tell apart (1 for int, 0.01 for fixed:2 …), so two ticks never show the same
 * text. `auto` and `plain` show at most six decimals (#383). `compact:N` shows N significant digits, so its floor
 * follows the size of the largest number on the axis (`magnitude`): for 12,345 with compact (2 digits), 1,000.
 */
export function stepFloor(format: Format, magnitude = 0): number {
  if (format.kind === 'int') return 1;
  if (format.kind === 'fixed' || format.kind === 'pct') return 10 ** -format.digits;
  if (format.kind === 'percent') return 10 ** -(format.digits + 2);
  if (format.kind === 'plain' && format.digits !== undefined) return 10 ** -format.digits;
  if (format.kind === 'compact') return magnitude > 0 && Number.isFinite(magnitude) ? 10 ** (Math.floor(Math.log10(magnitude)) - format.digits + 1) : 0;
  return 1e-6;
}

/** The step floor of a line chart's value axis: the format's, for the largest of the values and the fixed ends. */
export function scaleFloor(format: Format | string, values: readonly number[], min?: number, max?: number): number {
  // A format that doesn't parse (only in hand-edited markup) is formatted as auto by the runtime, so its floor is auto's.
  if (typeof format === 'string') return stepFloor({ kind: 'auto' });
  const magnitude = [...values, min ?? 0, max ?? 0].reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return stepFloor(format, magnitude);
}

/**
 * A line chart's value axis for a format: lineScale with the format's step floor. Rounding the ends out can reach a
 * larger number than any value (min=9950 and 9960 give a top tick of 10,050), and compact shows its N significant
 * digits of that larger number, so the floor is taken again from the scale's own ends until it holds (#387 review).
 * The server, the sanitized SVG and the runtime all use this, so they draw the same scale.
 */
export function formatScale(values: readonly number[], format: Format | string, min?: number, max?: number): LineScale {
  let floor = scaleFloor(format, values, min, max);
  let scale = lineScale(values, min, max, floor);
  for (let i = 0; i < 3; i++) {
    const wider = scaleFloor(format, [scale.lo, scale.hi], min, max);
    if (!(wider > floor)) break;
    floor = wider;
    scale = lineScale(values, min, max, floor);
  }
  return scale;
}

/**
 * The value axis labels for a scale's ticks. Ticks a format can't tell apart happen only when both ends are fixed closer
 * together than the format shows (`min=9950 max=10050 format=compact` reads 10K twice); the author chose both numbers,
 * so the labels then get more precision, the least that tells every label apart, up to 15 digits: more significant
 * digits for compact (10K and 10K become 9.95K and 10.1K), more decimals for the others (int becomes fixed:1 …,
 * auto fixed:7 …). Labels that are already distinct keep the format as is (#391). An axis never mixes compact's
 * words with scientific notation (#408).
 */
export function scaleLabels(ticks: readonly number[], spec: Format, locale: string | undefined): string[] {
  const format = axisFormat(spec, ticks);
  const texts = (f: Format) => ticks.map(v => formatNumber(v, f, locale));
  const distinct = (t: string[]) => new Set(t).size === t.length;
  let labels = texts(format);
  if (distinct(labels)) return labels;
  const [from, more]: [number, (n: number) => Format] =
    format.kind === 'compact' ? [format.digits + 1, digits => axisFormat({ kind: 'compact', digits }, ticks)]
    : format.kind === 'fixed' || format.kind === 'percent' || format.kind === 'pct' ? [format.digits + 1, digits => ({ kind: format.kind, digits })]
    : format.kind === 'plain' ? [format.digits === undefined ? 7 : format.digits + 1, digits => ({ kind: 'plain', digits })]
    : format.kind === 'int' ? [1, digits => ({ kind: 'fixed', digits })]
    : [7, digits => ({ kind: 'fixed', digits })];
  for (let digits = from; digits <= 15; digits++) {
    labels = texts(more(digits));
    if (distinct(labels)) break;
  }
  return labels;
}

/** A round tick step of at least `raw` (and `floor`): 1, 2, 2.5 (from 25 up) or 5 times a power of ten. */
export function niceStep(raw: number, floor = 0): number {
  const r = Math.max(raw, floor);
  if (!(r > 0) || !Number.isFinite(r)) return floor > 0 ? floor : 1;
  const e = Math.floor(Math.log10(r));
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m === 2.5 && e < 1) continue;
    const step = clean(m * 10 ** e);
    if (step >= r * (1 - 1e-9)) return step;
  }
  return clean(10 ** (e + 1));
}

/** A line chart's value axis: from `lo` (bottom) to `hi` (top), with evenly spaced `ticks` from lo to hi. */
export type LineScale = { lo: number; hi: number; ticks: number[] };

/**
 * The value axis over the shown values. Automatic: from min(0, smallest) to max(0, largest), both rounded out to a
 * round step, so there are 2 to 6 equal intervals. `min` and `max` fix an end (values beyond it are clamped there):
 * with both, up to 4 equal intervals no narrower than `floor`; with one, round steps from the fixed end. `floor` is the smallest step (stepFloor).
 * Halved differences keep values near the numeric limit from overflowing.
 */
export function lineScale(values: readonly number[], min?: number, max?: number, floor = 0): LineScale {
  // Round a tick to 12 significant digits only when that moves it by a negligible part of the step, so a large
  // end with a small span (min=1e12, values up to 1e12 + 1) keeps distinct ticks instead of collapsing (#382).
  const snap = (v: number, step: number) => { const c = clean(v); return Math.abs(c - v) <= step * 1e-6 ? c : v; };
  // Ticks lo + i·step, computed in halves so the top one can't overflow; undefined unless they are finite and
  // strictly increasing. `top` replaces the last tick (a fixed max).
  const stepped = (lo: number, step: number, n: number, top?: number): LineScale | undefined => {
    // Rounding out near ±1.7e308 can overflow to Infinity intervals; a scale has at most a handful (#387 review).
    if (!(n >= 1 && n <= 100)) return undefined;
    const ticks = Array.from({ length: n + 1 }, (_, i) => (i === 0 ? lo : i === n && top !== undefined ? top : snap(2 * (lo / 2 + i * (step / 2)), step)));
    return ticks.every((t, i) => Number.isFinite(t) && (i === 0 || t > ticks[i - 1]!)) ? { lo, hi: ticks[n]!, ticks } : undefined;
  };
  // n equal intervals from lo to hi (lo < hi), for fixed ends and as the fallback.
  const even = (lo: number, hi: number, n: number): LineScale => {
    const half = hi / 2 - lo / 2;
    // At large fixed ends, intermediate values may round to the same double. Reduce the bounded interval
    // count until every tick is distinct; one interval always preserves the two supplied ends (#383).
    for (; n > 1; n--) {
      const ticks = Array.from({ length: n + 1 }, (_, i) => (i === 0 ? lo : i === n ? hi : snap(2 * (lo / 2 + half * (i / n)), (half / n) * 2)));
      if (ticks.every((t, i) => Number.isFinite(t) && (i === 0 || t > ticks[i - 1]!))) return { lo, hi, ticks };
    }
    return { lo, hi, ticks: [lo, hi] };
  };
  // How many equal intervals fit between fixed ends: up to 4, none narrower than the format can tell apart.
  const parts = (lo: number, hi: number) => {
    let n = 4;
    while (n > 1 && (hi / 2 - lo / 2) / n * 2 < floor * (1 - 1e-9)) n--;
    return n;
  };
  const largest = values.reduce((a, v) => Math.max(a, v), -Infinity);
  const smallest = values.reduce((a, v) => Math.min(a, v), Infinity);
  if (min !== undefined && max !== undefined) return even(min, max, parts(min, max));
  if (min !== undefined) {
    const top = Math.max(largest, min);
    if (!(top > min)) {
      // Every value at or below min: one step up, at least 1, so a flat line at min=5 reads 5 and 6, not 5.000001.
      const up = min + Math.max(floor, 1);
      return even(min, up > min ? up : min + Math.abs(min) / 2 ** 40, 1);
    }
    const step = niceStep((top / 2 - min / 2) / 2, floor);
    const n = Math.max(1, Math.ceil(top / step - min / step - 1e-9));
    return stepped(min, step, n) ?? even(min, top, parts(min, top));
  }
  if (max !== undefined) {
    const bottom = Math.min(0, smallest);
    if (bottom === 0) return even(0, max, parts(0, max));
    const step = niceStep((max / 2 - bottom / 2) / 2, floor);
    const n = Math.max(1, Math.ceil(max / step - bottom / step - 1e-9));
    return stepped(2 * (max / 2 - n * (step / 2)), step, n, max) ?? even(bottom, max, parts(bottom, max));
  }
  const lo0 = Math.min(0, smallest), hi0 = Math.max(0, largest);
  if (hi0 === lo0) return even(0, floor > 1 ? floor : 1, 1);
  const step = niceStep((hi0 / 2 - lo0 / 2) / 2, floor);
  const lo = clean(Math.floor(lo0 / step + 1e-9) * step), hi = Math.ceil(hi0 / step - 1e-9) * step;
  // At least one interval: values too small for the step (5e-324) still get a top tick above the bottom one.
  const n = Math.max(1, Math.round(hi / step - lo / step));
  return (Number.isFinite(lo) ? stepped(lo, step, n) : undefined) ?? even(lo0, hi0, parts(lo0, hi0));
}

/** Where a value sits on the scale, from 0 (bottom) to 1 (top); values beyond an end are clamped to it. */
export function scaleAt(v: number, s: LineScale): number {
  const c = Math.min(Math.max(v, s.lo), s.hi);
  const span = s.hi / 2 - s.lo / 2;
  return span > 0 ? (c / 2 - s.lo / 2) / span : 0;
}

/**
 * The rows whose x labels are drawn: at most about 6, spread over the generated rows (`count`) so they don't
 * overlap at phone width. The first shown row is always labeled, and so is the last (it replaces the label
 * before it when the two would be too close).
 */
export function xTicks(rows: readonly number[], count: number): boolean[] {
  const picked = rows.map(() => false);
  if (!rows.length) return picked;
  const gap = Math.max(1, Math.ceil((count - 1) / 5));
  let last = 0;
  picked[0] = true;
  for (let i = 1; i < rows.length - 1; i++) if (rows[i]! - rows[last]! >= gap) { picked[i] = true; last = i; }
  const end = rows.length - 1;
  if (end > 0) {
    if (rows[end]! - rows[last]! < 0.75 * gap && last > 0) picked[last] = false;
    picked[end] = true;
  }
  return picked;
}

/** A line chart's numbers, as on the page (`data-active-line-values`): generated rows, shown row numbers, and per series a value per shown row (undefined: a gap). */
export type LineData = { count: number; rows: number[]; values: (number | undefined)[][] };

/** `count|row,row,…|v,v,,v;v,…`: an empty value is a gap. */
export function lineValuesAttribute(d: LineData): string {
  return `${d.count}|${d.rows.join(',')}|${d.values.map(s => s.map(v => (v === undefined ? '' : String(v))).join(',')).join(';')}`;
}

/** Parses `data-active-line-values` strictly: undefined unless it has `series` series of finite numbers or gaps, one per shown row. */
export function parseLineValues(raw: unknown, series: number): LineData | undefined {
  if (typeof raw !== 'string' || raw.length > 200_000) return undefined;
  const parts = raw.split('|');
  if (parts.length !== 3) return undefined;
  const isInt = (s: string) => /^\d{1,3}$/.test(s);
  if (!isInt(parts[0]!)) return undefined;
  const count = Number(parts[0]);
  if (count < 1 || count > MAX_ROWS) return undefined;
  const rowTexts = parts[1]!.split(',');
  if (!rowTexts.every(isInt)) return undefined;
  const rows = rowTexts.map(Number);
  if (rows.some((r, i) => r >= count || (i > 0 && r <= rows[i - 1]!))) return undefined;
  const lists = parts[2]!.split(';');
  if (lists.length !== series) return undefined;
  const values: (number | undefined)[][] = [];
  for (const list of lists) {
    const texts = list.split(',');
    if (texts.length !== rows.length) return undefined;
    const out: (number | undefined)[] = [];
    for (const t of texts) {
      if (t === '') { out.push(undefined); continue; }
      if (!/^-?[\d.]+(e[+-]?\d+)?$/.test(t)) return undefined;
      const v = Number(t);
      if (!Number.isFinite(v)) return undefined;
      out.push(v);
    }
    values.push(out);
  }
  return { count, rows, values };
}

/** An SVG element: tag, attributes in order (exact SVG names) and children. Built only from numbers and fixed class names. */
export type SvgPiece = { tag: string; attrs: [string, string][]; children?: SvgPiece[] };

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The SVG markup of a drawing, for the server render (inserted after sanitizing). */
export function svgMarkup(p: SvgPiece): string {
  return `<${p.tag}${p.attrs.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('')}>${(p.children ?? []).map(svgMarkup).join('')}</${p.tag}>`;
}

/**
 * The plot of a line chart, in a unit box stretched to the graph (viewBox 0 0 1 1, preserveAspectRatio none; the
 * CSS keeps strokes from scaling): a gridline at every tick, a zero line when 0 is inside the scale, and one path per
 * shown series. Rows sit at the middle of equal slots, one slot per generated row, so `every` keeps true spacing. A
 * gap (an error, or a hidden value) breaks the line; a point with gaps on both sides is drawn as a dot.
 */
export function lineDrawing(d: LineData, shown: readonly boolean[], colors: readonly number[], scale: LineScale): SvgPiece {
  const y = (v: number) => String(round4(1 - scaleAt(v, scale)));
  const children: SvgPiece[] = [];
  const zero = scale.lo < 0 && scale.hi > 0;
  for (const t of scale.ticks) {
    if (zero && t === 0) continue;
    const at = y(t);
    children.push({ tag: 'line', attrs: [['class', 'active-line-grid'], ['x1', '0'], ['x2', '1'], ['y1', at], ['y2', at]] });
  }
  if (zero) { const at = y(0); children.push({ tag: 'line', attrs: [['class', 'active-line-zero'], ['x1', '0'], ['x2', '1'], ['y1', at], ['y2', at]] }); }
  d.values.forEach((list, s) => {
    if (!shown[s]) return;
    let path = '';
    let run = 0;
    list.forEach((v, i) => {
      const x = String(round4((d.rows[i]! + 0.5) / d.count));
      if (v === undefined) { run = 0; return; }
      const point = `${x} ${y(v)}`;
      const isolated = run === 0 && (i === list.length - 1 || list[i + 1] === undefined);
      path += run === 0 ? `M${point}${isolated ? `L${point}` : ''}` : `L${point}`;
      run++;
    });
    if (path) children.push({ tag: 'path', attrs: [['class', `active-line-path active-chart-c${sliceColor(s, colors[s])}`], ['d', path]] });
  });
  return { tag: 'svg', attrs: [['class', 'active-line-svg'], ['viewBox', '0 0 1 1'], ['preserveAspectRatio', 'none'], ['aria-hidden', 'true'], ['focusable', 'false']], children };
}

export type LineOptions = {
  format: Format; xformat: Format; locale: string | undefined; min?: number; max?: number; limit: number; hasUntil: boolean;
  /** False when the server defers drawing until after sanitizing. Defaults to true. */
  draw?: boolean;
};

export type GeneratedLine = {
  /** Per series: whether it is shown (show= is not 0). Hidden series leave the drawing, the scale, the legend and the table. */
  shown: boolean[];
  /** The value axis labels, top to bottom. */
  yLabels: Piece[];
  /** One slot per generated row; labeled slots hold the row's x text. */
  xLabels: Piece[];
  /** The data table's rows: x as the row header, then each series. */
  rows: Piece[];
  /** `data-active-line-values`, when there are rows. */
  values?: string;
  drawing?: SvgPiece;
  status: string;
  /** Problems for the render's diagnostics: the first per series (value or show) and the first in x. */
  problems: { kind: 'x' | 'value' | 'show'; series: number; row: number; message: string }[];
};

/**
 * Builds a line chart from the generator's result (cells in `lineCells` order) and each series' show= result.
 * An error in a value breaks that line at the row, shows `⚠ message` in the table and is reported; nothing throws.
 * A missing number (#547) breaks the line too, with — in the table and no report.
 */
export function generatedLine(t: LineTemplate, result: RowsResult<NumberResult>, shows: readonly (Result | undefined)[], o: LineOptions): GeneratedLine {
  const first = t.x !== undefined ? 1 : 0;
  const shown = t.series.map((_, s) => shownBy(shows[s]));
  const problems: GeneratedLine['problems'] = [];
  t.series.forEach((_, s) => { const r = shows[s]; if (r?.kind === 'error') problems.push({ kind: 'show', series: s, row: 0, message: r.message }); });
  const xTexts = result.cells.map((cells, i): { text: string; error?: string } => {
    if (t.x === undefined) return { text: formatNumber(result.shown[i]!, o.xformat, o.locale) };
    const r = cells[0]!;
    if (r.kind === 'error') {
      if (!problems.some(p => p.kind === 'x')) problems.push({ kind: 'x', series: -1, row: result.shown[i]!, message: r.message });
      return { text: `⚠ ${r.message}`, error: r.message };
    }
    return { text: r.kind === 'none' ? MISSING_TEXT : formatNumber(r.value, o.xformat, o.locale) };
  });
  const values = t.series.map((_series, s) => result.cells.map((cells, i) => {
    if (!shown[s]) return undefined;
    const r = cells[first + s]!;
    if (r.kind === 'none') return undefined;
    const message = r.kind === 'error' ? r.message : Number.isFinite(r.value) ? undefined : 'a line value must be a finite number';
    if (message !== undefined) {
      if (!problems.some(p => p.kind === 'value' && p.series === s)) problems.push({ kind: 'value', series: s, row: result.shown[i]!, message });
      return undefined;
    }
    return (r as { value: number }).value;
  }));
  const finite = values.flat().filter((v): v is number => v !== undefined);
  const scale = finite.length ? formatScale(finite, o.format, o.min, o.max) : undefined;
  const data: LineData = { count: result.count, rows: result.shown, values };
  const labeled = xTicks(result.shown, result.count);
  const slots: (string | undefined)[] = Array.from({ length: result.count }, () => undefined);
  result.shown.forEach((r, i) => { if (labeled[i]) slots[r] = xTexts[i]!.error !== undefined ? '⚠' : xTexts[i]!.text; });
  const rows = result.cells.map((cells, i): Piece => ({
    tag: 'tr',
    children: [
      { tag: 'th', props: { scope: 'row', ...(xTexts[i]!.error !== undefined ? { className: ['active-error'] } : {}) }, children: [xTexts[i]!.text] },
      ...t.series.map((_, s): Piece => {
        const r = cells[first + s]!;
        const bad = shown[s] && r.kind !== 'none' && values[s]![i] === undefined;
        const text = !shown[s] ? '' : r.kind === 'none' ? MISSING_TEXT : bad ? `⚠ ${r.kind === 'error' ? r.message : 'a line value must be a finite number'}` : formatNumber((r as { value: number }).value, o.format, o.locale);
        return { tag: 'td', props: { ...(bad ? { className: ['active-error'] } : {}), ...(shown[s] ? {} : { hidden: true }) }, children: [text] };
      }),
    ],
  }));
  const problem = problems[0];
  const label = (s: number) => t.series[s]!.label;
  const problemText = !problem ? '' : problem.kind === 'show' ? `⚠ ${label(problem.series)}: show: ${problem.message}`
    : `⚠ ${problem.kind === 'x' ? 'x' : label(problem.series)}, row ${problem.row + 1}: ${problem.message}`;
  // No rows at all (an empty rows= array, #517) is an empty chart, as for bars; a failed generator says why instead.
  const nothing = !shown.some(Boolean) ? 'Nothing to show: every series is hidden.' : result.count > 0 && !finite.length ? 'Nothing to show: no series has a value.'
    : result.count === 0 && result.end.kind !== 'error' ? NOTHING_SHOWN : '';
  return {
    shown,
    yLabels: scale ? scaleLabels([...scale.ticks].reverse(), o.format, o.locale).map(text => ({ tag: 'span', children: [text] })) : [],
    xLabels: scale ? slots.map((text): Piece => ({ tag: 'span', ...(text !== undefined ? { children: [{ tag: 'span', children: [text] }] } : {}) })) : [],
    rows,
    ...(result.count > 0 ? { values: lineValuesAttribute(data) } : {}),
    ...(scale && o.draw !== false ? { drawing: lineDrawing(data, shown, t.series.map(s => s.color), scale) } : {}),
    status: [rowsStatus(result.end, o.limit, o.hasUntil), nothing, problemText].filter(Boolean).join(' '),
    problems,
  };
}
