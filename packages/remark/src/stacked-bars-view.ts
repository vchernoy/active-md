import type { ElementContent } from 'hast';
import type { BarsBody } from './bar-figure.js';
import type { BarsOptions } from './bar-options.js';
import { barTextHidden } from './bar-texts.js';
import { evaluateShow, type ChartItemContext } from './chart-items.js';
import { element, span } from './hast-nodes.js';
import type { LegendSegment } from './stack-legend.js';
import { stackState } from './stack-state.js';
import { stackTexts } from './stack-texts.js';
import type { StackedBar, StackedBars } from './stacked-bars.js';

type ViewContext = Pick<ChartItemContext, 'at' | 'report'> & { locale: string | undefined };

/** What one bar shows now. */
type BarView = {
  hidden: boolean;
  /** `hidden`: by the segment's own show=. `visible`: the bar is not hidden either. `text`: its part of the bar's text alternative. */
  segments: { hidden: boolean; visible: boolean; text: string }[];
  /** The bar's total, or what is wrong with the bar. */
  total: string;
  failed: boolean;
  /** A total too large for a number has no text, and then no "; total" before it (#372). */
  noTotal: boolean;
};

/** Evaluates the bars, reports their errors, and draws one row per bar and the legend. */
export function drawStackedBars(chart: StackedBars, options: BarsOptions, shown: boolean, ctx: ViewContext): BarsBody {
  const { bars, legend } = chart;
  const { views, values } = evaluateBars(chart, options, shown, ctx);
  return {
    properties: { dataActiveBarStack: options.stack, ...(values ? { dataActiveBarValues: values.map(row => row.join(',')).join(';') } : {}) },
    rows: bars.map((bar, b) => barRow(bar, views[b]!, legend, options.labels)),
    key: legendList(legend, views),
    conditional: bars.some(bar => bar.show || bar.segments.some(segment => segment.show)),
    empty: views.every(view => view.hidden),
  };
}

/** Evaluates first every show= condition, then the values; the errors are reported in that order. */
function evaluateBars({ bars, legend }: StackedBars, { stack, format }: BarsOptions, shown: boolean, ctx: ViewContext): { views: BarView[]; values: number[][] | undefined } {
  const nameOf = (bar: StackedBar, s: number) => `${bar.name}, segment "${legend[s]!.name}"`;
  const barShows = bars.map(bar => evaluateShow(bar.show, bar.name, bar.node, shown, ctx));
  const segmentShows = bars.map(bar => bar.segments.map((segment, s) => evaluateShow(segment.show, nameOf(bar, s), segment.node, shown, ctx)));
  const visible = segmentShows.map((row, b) => row.map(show => !barShows[b]!.hidden && !show.hidden));
  const state = shown ? stackState(bars.map(bar => bar.segments.map(segment => segment.compiled.evaluate())), visible, stack) : undefined;
  const texts = state ? stackTexts(state, visible, legend.map(segment => segment.text), stack, format, ctx.locale) : undefined;
  if (state?.kind === 'error') {
    const bar = bars[state.bar]!;
    ctx.report({ message: `${nameOf(bar, state.segment)}: ${state.message}`, severity: 'error' }, ctx.at(bar.segments[state.segment]!.node));
  }
  const views = bars.map((_, b): BarView => {
    const shows = segmentShows[b]!;
    const invalid = state?.kind === 'error' && state.bar === b;
    // A show= that failed keeps its item shown; the bar's text says so.
    const s = shows.findIndex(show => show.problem);
    const problem = invalid ? undefined : barShows[b]!.problem ?? (s >= 0 ? `${legend[s]!.text}: ${shows[s]!.problem}` : undefined);
    const total = texts?.totals[b] ?? '';
    // A bar with every segment hidden is hidden as a whole (#372), unless its own show= failed: the error
    // keeps it shown with its ⚠ note, like every other show= error (#374 review).
    const hidden = !visible[b]!.some(Boolean) && !barShows[b]!.problem;
    return {
      hidden,
      segments: shows.map((show, i) => ({ hidden: show.hidden, visible: visible[b]![i]!, text: texts?.parts[b]![i] ?? '' })),
      total: problem ? `⚠ ${problem}` : total,
      failed: invalid || !!problem,
      noTotal: state?.kind === 'ok' && !hidden && !problem && !total,
    };
  });
  return { views, values: state?.kind === 'ok' ? state.values : undefined };
}

function barRow(bar: StackedBar, view: BarView, legend: readonly LegendSegment[], labels: BarsOptions['labels']): ElementContent {
  return element('li', { className: ['active-chart-item'], ...(bar.show ? { dataActiveShow: bar.show.source } : {}), ...(view.hidden ? { hidden: true } : {}) }, [
    span(['active-chart-label'], [...bar.content, span(['active-visually-hidden'], ': ')]),
    span(['active-bar-track'], []),
    // The bar's text alternative, one part per segment; shown with labels=value, otherwise for screen readers only.
    span(['active-bar-parts', ...(labels === 'value' ? [] : ['active-visually-hidden'])], bar.segments.map((segment, s) => span(['active-bar-part'], view.segments[s]!.text, {
      dataActiveSegment: segment.expression, dataActiveColor: String(legend[s]!.color), ...(segment.show ? { dataActiveShow: segment.show.source } : {}), ...(view.segments[s]!.hidden ? { hidden: true } : {}),
    }))),
    span(['active-visually-hidden'], '; total ', view.noTotal ? { hidden: true } : {}),
    span(['active-chart-share', ...(view.failed ? ['active-error'] : barTextHidden(labels, true, view.total) ? ['active-visually-hidden'] : [])], view.total),
  ]);
}

/** One swatch per segment, hidden while that segment is hidden in every bar. Each bar's text names its segments, so the legend is only for sight. */
function legendList(legend: readonly LegendSegment[], views: readonly BarView[]): ElementContent {
  return element('ul', { className: ['active-chart-legend', 'active-bars-key'], ariaHidden: 'true' }, legend.map(({ content, color }, s) => element('li', {
    className: ['active-chart-item'], dataActiveColor: String(color), ...(views.some(view => view.segments[s]!.visible) ? {} : { hidden: true }),
  }, [span(['active-chart-swatch', `active-chart-c${color}`], []), span(['active-chart-label'], content)])));
}
