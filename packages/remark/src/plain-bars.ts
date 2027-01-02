import type { LeafDirective } from 'mdast-util-directive';
import type { BarsBody } from './bar-figure.js';
import type { BarsOptions } from './bar-options.js';
import { barState } from './bar-state.js';
import { barTextHidden, barTexts } from './bar-texts.js';
import { evaluateShow, readChartItem, type ChartItem, type ChartItemContext, type ChartProblem } from './chart-items.js';
import { element, span } from './hast-nodes.js';

/** Reads the ::bar[Label]{value=expr color=N show=expr} lines of a chart without segments. */
export function readPlainBars(lines: readonly LeafDirective[], shown: boolean, ctx: ChartItemContext): ChartItem[] | ChartProblem {
  const bars: ChartItem[] = [];
  for (const line of lines) {
    const bar = readChartItem(line, 'bar', shown, ctx);
    if ('problem' in bar) return bar;
    bars.push(bar);
  }
  return bars;
}

/** Evaluates the bars, reports their errors and draws one row per bar: its label, its bar and its value. */
export function drawPlainBars(bars: readonly ChartItem[], { labels, format }: BarsOptions, shown: boolean, ctx: Pick<ChartItemContext, 'at' | 'report'> & { locale: string | undefined }): BarsBody {
  const shows = bars.map(bar => evaluateShow(bar.show, bar.name, bar.node, shown, ctx));
  const visible = shows.map(show => !show.hidden);
  const state = shown ? barState(bars.map(bar => bar.compiled.evaluate()), visible) : undefined;
  const texts = state ? barTexts(state, bars.length, format, ctx.locale, visible) : bars.map(() => '');
  if (state?.kind === 'error') ctx.report({ message: `${bars[state.index]!.name}: ${state.message}`, severity: 'error' }, ctx.at(bars[state.index]!.node));
  const rows = bars.map((bar, i) => {
    const failed = state?.kind === 'error' && state.index === i;
    const problem = !failed && shows[i]!.problem;
    return element('li', {
      className: ['active-chart-item'], dataActiveBar: bar.expression, dataActiveBarColor: String(bar.color ?? 1), ...(bar.show ? { dataActiveShow: bar.show.source } : {}), ...(shows[i]!.hidden ? { hidden: true } : {}),
    }, [
      span(['active-chart-label'], bar.content),
      // The row's bar; its SVG is added after sanitizing (server) or drawn by the runtime.
      span(['active-bar-track'], []),
      // With labels=none the value stays in the row for screen readers, visually hidden; an error stays visible.
      span(['active-chart-share', ...(failed || problem ? ['active-error'] : barTextHidden(labels, false, texts[i]!) ? ['active-visually-hidden'] : [])], problem ? `⚠ ${problem}` : texts[i]!),
    ]);
  });
  return {
    properties: state?.kind === 'ok' ? { dataActiveBarValues: state.values.join(',') } : {},
    rows, conditional: bars.some(bar => bar.show), empty: !visible.some(Boolean),
  };
}
