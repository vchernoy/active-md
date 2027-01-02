import type { BarsTemplate } from './bars-cells.js';
import { failedShow, labelSpan, rowProblem, trackSpan, valueSpan, type BarsChart, type BarsOptions, type BarsRow } from './bars-rows.js';
import { sliceColor } from './chart-colors.js';
import { shownBy } from './chart-values.js';
import { span, type Piece } from './pieces.js';
import { stackLayout } from './stack-layout.js';
import { stackState } from './stack-state.js';
import { stackTexts } from './stack-texts.js';

/** What one bar shows. */
type BarView = {
  hidden: boolean;
  /** Each segment's part of the bar's text alternative. */
  parts: string[];
  /** The bar's total, or what is wrong with the bar. */
  total: string;
  failed: boolean;
  /** A total too large for a number has no text, and then no "; total" before it (#372). */
  noTotal: boolean;
};

/** Generated bars of segments: one value for each segment of a row, and a color for each segment. */
export function stackedBars(rows: readonly BarsRow[], segments: NonNullable<BarsTemplate['segments']>, o: BarsOptions): BarsChart {
  const names = segments.map(s => s.label);
  const colors = segments.map((s, i) => sliceColor(i, s.color));
  const visible = rows.map(row => row.segmentShows.map(show => shownBy(row.show) && shownBy(show)));
  const state = stackState(rows.map(row => row.values), visible, o.stack);
  const texts = stackTexts(state, visible, names, o.stack, o.format, o.locale);
  const layout = state.kind === 'ok' ? stackLayout(state.values, visible, o.stack, o.max) : undefined;
  const views = rows.map((row, b): BarView => {
    const invalid = state.kind === 'error' && state.bar === b;
    const show = invalid ? undefined : failedShow(row);
    const total = texts.totals[b]!;
    // A bar with every segment hidden is hidden as a whole (#372), unless its own show= failed: the error
    // keeps it shown with its ⚠ note, like every other show= error (#374 review).
    const hidden = !visible[b]!.some(Boolean) && row.show?.kind !== 'error';
    return {
      hidden, parts: texts.parts[b]!,
      total: show ? `⚠ ${show.segment >= 0 ? `${names[show.segment]}: ` : ''}show: ${show.message}` : total,
      failed: invalid || !!show,
      noTotal: state.kind === 'ok' && !hidden && !show && !total,
    };
  });
  return {
    items: rows.map((row, b) => barRow(row, views[b]!, colors, o.labels)),
    ...(state.kind === 'ok' ? { values: state.values.map(r => r.join(',')).join(';') } : {}),
    tracks: views.map((view, b) => (layout && !view.hidden ? layout.bars[b]!.map(part => ({ ...part, color: colors[part.segment]! })) : undefined)),
    ...(layout?.zero !== undefined ? { zero: layout.zero } : {}),
    key: segments.map((_, s) => visible.some(row => row[s])), empty: views.every(view => view.hidden),
    ...(state.kind === 'error' ? { problem: rowProblem(rows[state.bar]!, 'value', state.message, state.segment) } : {}),
  };
}

function barRow(row: BarsRow, view: BarView, colors: readonly number[], labels: BarsOptions['labels']): Piece {
  return {
    tag: 'li', props: { className: ['active-chart-item'], ...(view.hidden ? { hidden: true } : {}) }, children: [
      labelSpan(row.label, [span(['active-visually-hidden'], ': ')]),
      trackSpan(),
      // The bar's text alternative, one part per segment; shown with labels=value, otherwise for screen readers only.
      span(['active-bar-parts', ...(labels === 'value' ? [] : ['active-visually-hidden'])], colors.map((color, s) => span(['active-bar-part'], view.parts[s]!, {
        dataActiveColor: String(color), ...(shownBy(row.segmentShows[s]) ? {} : { hidden: true }),
      }))),
      span(['active-visually-hidden'], '; total ', view.noTotal ? { hidden: true } : {}),
      valueSpan(view.total, view.failed, labels, true),
    ],
  };
}
