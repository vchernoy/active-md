import { shownBarLayout } from './bar-layout.js';
import { barState } from './bar-state.js';
import { barTexts } from './bar-texts.js';
import { failedShow, labelSpan, rowProblem, trackSpan, valueSpan, type BarsChart, type BarsOptions, type BarsRow } from './bars-rows.js';
import { sliceColor } from './chart-colors.js';
import { shownBy } from './chart-values.js';

/** Generated bars without segments: one value for each row, all in one color. */
export function plainBars(rows: readonly BarsRow[], explicitColor: number | undefined, o: BarsOptions): BarsChart {
  const visible = rows.map(row => shownBy(row.show));
  const state = barState(rows.map(row => row.values[0]!), visible);
  const texts = barTexts(state, rows.length, o.format, o.locale, visible);
  const layout = state.kind === 'ok' ? shownBarLayout(state.values, o.max, visible) : undefined;
  const color = sliceColor(0, explicitColor);
  return {
    items: rows.map((row, i) => {
      const invalid = state.kind === 'error' && state.index === i;
      const show = invalid ? undefined : failedShow(row);
      return {
        tag: 'li', props: { className: ['active-chart-item'], dataActiveBarColor: String(color), ...(visible[i] ? {} : { hidden: true }) },
        children: [labelSpan(row.label), trackSpan(), valueSpan(show ? `⚠ show: ${show.message}` : texts[i]!, invalid || !!show, o.labels, false)],
      };
    }),
    ...(state.kind === 'ok' ? { values: state.values.join(',') } : {}),
    tracks: rows.map((_, i) => { const bar = layout?.bars[i]; return bar ? [{ ...bar, color }] : undefined; }),
    ...(layout?.zero !== undefined ? { zero: layout.zero } : {}),
    key: [], empty: !visible.some(Boolean),
    ...(state.kind === 'error' ? { problem: rowProblem(rows[state.index]!, 'value', state.message) } : {}),
  };
}
