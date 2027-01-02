import { formatNumber, type Format, type Result, type RowsResult } from '@vchernoy/calc';
import { NOTHING_SHOWN, shownBy } from './chart-values.js';
import { rowsStatus } from './generated-rows.js';
import { seriesPoints, xResults, type LineTemplate, type SeriesPoints } from './line-cells.js';
import { lineValuesAttribute, type LineData } from './line-data.js';
import { lineDrawing } from './line-drawing.js';
import { rowTexts, xLabels, type RowX } from './line-x-axis.js';
import { MISSING_TEXT, type NumberResult } from './number-results.js';
import type { Piece, SvgPiece } from './pieces.js';
import { formatScale, scaleLabels } from './value-axis.js';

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
type LineProblem = GeneratedLine['problems'][number];

/** What is drawn of a result: its number, or a gap. */
const plotValue = (r: NumberResult | undefined): number | undefined => (r?.kind === 'value' ? r.value : undefined);

/** The first problem of each part: every series' show=, then x, then every series' value. */
function lineProblems(t: LineTemplate, shows: readonly (Result | undefined)[], xs: readonly RowX[], points: SeriesPoints, rows: readonly number[]): LineProblem[] {
  const problems: LineProblem[] = [];
  t.series.forEach((_, series) => { const r = shows[series]; if (r?.kind === 'error') problems.push({ kind: 'show', series, row: 0, message: r.message }); });
  const x = xs.findIndex(({ error }) => error !== undefined);
  if (x >= 0) problems.push({ kind: 'x', series: -1, row: rows[x]!, message: xs[x]!.error! });
  for (const [series, list] of points.entries()) {
    for (const [i, r] of (list ?? []).entries()) if (r.kind === 'error') { problems.push({ kind: 'value', series, row: rows[i]!, message: r.message }); break; }
  }
  return problems;
}

/** The data table's rows. A hidden series keeps its cells, hidden and empty. */
function tableRows(xs: readonly RowX[], points: SeriesPoints, { format, locale }: LineOptions): Piece[] {
  return xs.map(({ text, error }, i): Piece => ({
    tag: 'tr',
    children: [
      { tag: 'th', props: { scope: 'row', ...(error !== undefined ? { className: ['active-error'] } : {}) }, children: [text] },
      ...points.map((list): Piece => {
        if (!list) return { tag: 'td', props: { hidden: true }, children: [''] };
        const r = list[i]!;
        if (r.kind === 'error') return { tag: 'td', props: { className: ['active-error'] }, children: [`⚠ ${r.message}`] };
        return { tag: 'td', props: {}, children: [r.kind === 'none' ? MISSING_TEXT : formatNumber(r.value, format, locale)] };
      }),
    ],
  }));
}

/** Why there is no line at all, if there is none. */
function emptyNote(result: RowsResult<NumberResult>, shown: readonly boolean[], hasValue: boolean): string {
  if (!shown.some(Boolean)) return 'Nothing to show: every series is hidden.';
  if (result.count > 0) return hasValue ? '' : 'Nothing to show: no series has a value.';
  // No rows at all (an empty rows= array, #517) is an empty chart, as for bars; a failed generator says why instead.
  return result.end.kind !== 'error' ? NOTHING_SHOWN : '';
}

function problemNote(problem: LineProblem | undefined, t: LineTemplate): string {
  if (!problem) return '';
  const name = problem.kind === 'x' ? 'x' : t.series[problem.series]!.label;
  return `⚠ ${name}${problem.kind === 'show' ? ': show' : `, row ${problem.row + 1}`}: ${problem.message}`;
}

/**
 * Builds a line chart from the generator's result (cells in `lineCells` order) and each series' show= result.
 * An error in a value breaks that line at the row, shows `⚠ message` in the table and is reported; nothing throws.
 * A missing number (#547) breaks the line too, with — in the table and no report.
 */
export function generatedLine(t: LineTemplate, result: RowsResult<NumberResult>, shows: readonly (Result | undefined)[], o: LineOptions): GeneratedLine {
  const shown = t.series.map((_, s) => shownBy(shows[s]));
  const xs = rowTexts(result.shown, xResults(t, result), o.xformat, o.locale);
  const points = seriesPoints(t, result, shown);
  const values = points.map(list => result.cells.map((_, i) => plotValue(list?.[i])));
  const data: LineData = { count: result.count, rows: result.shown, values };
  const drawn = values.flat().filter(v => v !== undefined);
  const scale = drawn.length ? formatScale(drawn, o.format, o.min, o.max) : undefined;
  const problems = lineProblems(t, shows, xs, points, result.shown);
  return {
    shown,
    yLabels: scale ? scaleLabels([...scale.ticks].reverse(), o.format, o.locale).map(text => ({ tag: 'span', children: [text] })) : [],
    xLabels: scale ? xLabels(result.shown, result.count, xs) : [],
    rows: tableRows(xs, points, o),
    ...(result.count > 0 ? { values: lineValuesAttribute(data) } : {}),
    ...(scale && o.draw !== false ? { drawing: lineDrawing(data, shown, t.series.map(s => s.color), scale) } : {}),
    status: [rowsStatus(result.end, o.limit, o.hasUntil), emptyNote(result, shown, drawn.length > 0), problemNote(problems[0], t)].filter(Boolean).join(' '),
    problems,
  };
}
