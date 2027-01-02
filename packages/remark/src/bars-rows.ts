import type { Format } from '@vchernoy/calc';
import { barTextHidden, type BarLabels, type StackLabels } from './bar-texts.js';
import type { BarsResults } from './bars-cells.js';
import { span, type Piece } from './pieces.js';
import type { RowLabel } from './row-label.js';
import type { BarStack } from './stack-state.js';
import { STRING_OUTPUT_LIMIT } from './string-output.js';

/* What plain and stacked generated bars share: their options, rows and result, and the pieces that both have. */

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

/** What one kind of chart makes of the rows. `problem`: in a value. */
export type BarsChart = Omit<GeneratedBars, 'status'>;
export type BarsProblem = NonNullable<GeneratedBars['problem']>;

/** A shown row: its number among the generated ones, its label with the texts filled in, and its results. */
export type BarsRow = Omit<BarsResults, 'label'> & { row: number; label: RowLabel };

/** A problem of a row, in the bar itself or in one of its segments. */
export const rowProblem = (row: BarsRow, where: BarsProblem['where'], message: string, segment = -1): BarsProblem =>
  ({ row: row.row, label: row.label.text, message, where, segment });

/** The first show= of a row that failed: the bar's own (`segment` -1), then the segments'. Its item stays shown, and the row says why. */
export function failedShow(row: BarsRow): { segment: number; message: string } | undefined {
  for (const [i, show] of [row.show, ...row.segmentShows].entries()) if (show?.kind === 'error') return { segment: i - 1, message: show.message };
  return undefined;
}

/** A row's label, with `after` in it. */
export function labelSpan({ content, error }: RowLabel, after: Piece[] = []): Piece {
  return span(['active-chart-label', ...(error !== undefined ? ['active-error'] : []), ...(error === STRING_OUTPUT_LIMIT ? ['active-text-limit'] : [])], [...content, ...after]);
}

/** The row's bar; its SVG is added after sanitizing (server) or drawn by the runtime. */
export const trackSpan = (): Piece => ({ tag: 'span', props: { className: ['active-bar-track'] } });

/** A row's value or total, or what is wrong with the row, which is never hidden. */
export function valueSpan(text: string, failed: boolean, labels: BarsOptions['labels'], stacked: boolean): Piece {
  return span(['active-chart-share', ...(failed ? ['active-error'] : barTextHidden(labels, stacked, text) ? ['active-visually-hidden'] : [])], text);
}
