import type { RootContent } from 'mdast';
import type { ContainerDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import { barsFigure, type BarsBody } from './bar-figure.js';
import { BARS_OPTIONS, barsOptionProperties, readBarsOptions } from './bar-options.js';
import type { ChartProblem } from './chart-items.js';
import { MAX_BARS } from './chart-limits.js';
import type { BlockErrors, CaptionFn, ChartLabelFn, ChartTitleFn, ConstantControlValueFn, DirectiveBaseContext, LiveAttrFn, NodePosition, Session } from './directive-context.js';
import { GENERATOR_KEYS } from './generated-rows.js';
import type { PageLimit } from './page-limit.js';
import { drawPlainBars, readPlainBars } from './plain-bars.js';
import { drawStackedBars } from './stacked-bars-view.js';
import { readStackedBars, type BarLines } from './stacked-bars.js';

/** What bar chart rendering needs; chart-contexts.ts puts it together (#775). */
export type BarsContext = DirectiveBaseContext & BlockErrors & {
  file: VFile;
  locale: string | undefined;
  session: Session;
  showsMissing: { missing: true };
  /** Of the whole page; counted only for a chart that renders. */
  barItems: PageLimit;
  constantControlValue: ConstantControlValueFn;
  chartTitle: ChartTitleFn;
  chartLabel: ChartLabelFn;
  liveAttribute: LiveAttrFn;
  caption: CaptionFn;
  generatedBarsChart: (node: ContainerDirective) => void;
};

/**
 * :::bars[Title]{labels=… format=… max=… direction=… stack=…} (#160, #364). A plain bar is
 * ::bar[Label]{value=expr color=N show=expr}; a stacked bar is a ::bar[Label]{show=expr} line followed by its
 * ::segment[Label]{value=expr color=N show=expr} lines, up to the next ::bar. One list row per bar (label, bar,
 * value): the list is the text alternative, and each row's SVG is added after sanitizing, from numbers only.
 */
export function renderBars(node: ContainerDirective, ctx: BarsContext): void {
  const attrs = node.attributes ?? {};
  // Generated rows (#365): one ::bar line (and its segments) is the template of every row.
  if (Object.keys(attrs).some(key => GENERATOR_KEYS.includes(key))) return ctx.generatedBarsChart(node);
  // A problem in one child line is reported at that line; the chart shows it in place of the bars.
  const fail = (message: string, where?: NodePosition) => ctx.failBlock(node, message, where);
  if (Object.keys(attrs).some(key => !BARS_OPTIONS.includes(key))) return fail('bars accepts only labels, format, max, direction and stack');
  const segmented = node.children.some(child => child.type === 'leafDirective' && child.name === 'segment');
  const options = readBarsOptions(attrs, segmented, 'each ::bar', ctx.constantControlValue);
  if (typeof options === 'string') return fail(options);
  const shown = ctx.isVisible(node);
  const title = ctx.chartTitle(node, shown);
  if (!title.content.length) return fail('bars needs a nonempty bracket title, e.g. :::bars[Monthly costs]');
  const lines = groupLines(node.children.slice(1));
  if ('problem' in lines) return fail(lines.problem, lines.where);

  let body: BarsBody;
  if (segmented) {
    const chart = readStackedBars(lines, shown, ctx);
    if ('problem' in chart) return fail(chart.problem, chart.where);
    const tooMany = ctx.barItems.take(chart.bars.length * chart.legend.length);
    if (tooMany) return ctx.overLimit(node, tooMany);
    body = drawStackedBars(chart, options, shown, ctx);
  } else {
    const bars = readPlainBars(lines.map(({ bar }) => bar), shown, ctx);
    if ('problem' in bars) return fail(bars.problem, bars.where);
    const tooMany = ctx.barItems.take(bars.length);
    if (tooMany) return ctx.overLimit(node, tooMany);
    body = drawPlainBars(bars, options, shown, ctx);
  }
  node.children = [];
  node.data = barsFigure(title.text, ctx.caption(title), barsOptionProperties(attrs, options), body);
}

/** The ::bar lines of a chart. A stacked bar's segments are the ::segment lines after its ::bar, up to the next ::bar. */
function groupLines(rows: readonly RootContent[]): BarLines[] | ChartProblem {
  const bars: BarLines[] = [];
  for (const row of rows) {
    if (row.type === 'leafDirective' && row.name === 'segment') {
      const last = bars.at(-1);
      if (!last) return { problem: 'a ::segment belongs to the ::bar line above it; start the chart with ::bar[Label]', where: row };
      last.segments.push(row);
      continue;
    }
    if (row.type === 'containerDirective' && row.name === 'bar') return { problem: 'write a stacked bar as a ::bar[Label] line followed by its ::segment lines, not as a :::bar container', where: row };
    if (row.type !== 'leafDirective' || row.name !== 'bar') return { problem: 'bars children must be ::bar[label]{value=expression}', where: row };
    bars.push({ bar: row, segments: [] });
  }
  return bars.length && bars.length <= MAX_BARS ? bars : { problem: `bars needs 1 to ${MAX_BARS} bars` };
}
