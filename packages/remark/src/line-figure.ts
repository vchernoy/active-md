import type { ElementContent } from 'hast';
import type { ContainerDirective } from 'mdast-util-directive';
import type { CaptionFn, ChartLabel, NodePosition, RowsDirectiveContext } from './directive-context.js';
import type { GeneratedLine } from './generated-line.js';
import { element, span, text, type FigureData } from './hast-nodes.js';
import type { LineChartOptions } from './line-options.js';
import type { Series } from './line-series.js';

export type LineView = {
  node: ContainerDirective;
  title: ChartLabel;
  options: LineChartOptions;
  series: readonly Series[];
  /** What the rows give now; undefined in a hidden chart. */
  built: GeneratedLine | undefined;
};
export type LineFigureContext = Pick<RowsDirectiveContext, 'rowProperties' | 'toHast'> & {
  caption: CaptionFn;
  /** A label's markup for the second time on the page. */
  repeatLabel: (content: readonly ElementContent[], where: NodePosition) => ElementContent[];
};

/**
 * The figure of a line chart. It carries the expressions, from which the runtime draws the chart again. The legend and the
 * plot are pictures of the data table, which is what assistive technology reads.
 */
export function lineFigure(view: LineView, ctx: LineFigureContext): FigureData {
  const { node: { attributes }, title, options: { gen, min, max }, built } = view;
  return {
    hName: 'figure',
    hProperties: {
      className: ['active-chart', 'active-line'], dataActiveChart: 'line', ...ctx.rowProperties(gen),
      ...(attributes?.format !== undefined ? { dataActiveFormat: attributes.format ?? '' } : {}),
      ...(min !== undefined ? { dataActiveMin: String(min) } : {}), ...(max !== undefined ? { dataActiveMax: String(max) } : {}),
      ...(built?.values !== undefined ? { dataActiveLineValues: built.values } : {}),
    },
    hChildren: [
      ctx.caption(title),
      legend(view),
      plot(view, ctx),
      element('details', { className: ['active-line-toggle'] }, [element('summary', {}, [text('Show data')])]),
      element('div', { className: ['active-line-data'] }, [dataTable(view, ctx)]),
      element('p', { className: ['active-chart-status'], hidden: !built?.status }, [text(built?.status ?? '')]),
    ],
  };
}

/** A hidden series keeps its place in the legend and in the table, for the runtime. */
const hiddenIn = (built: GeneratedLine | undefined, series: number) => (!built || built.shown[series] ? {} : { hidden: true });

const xHeader = ({ xlabel, x }: LineChartOptions): string => xlabel ?? (x !== undefined ? 'x' : 'Row');

function legend({ series, built }: LineView): ElementContent {
  return element('ul', { className: ['active-chart-legend', 'active-line-key'], ariaHidden: 'true' }, series.map(({ color, show, content }, i) => element('li', {
    className: ['active-chart-item'], dataActiveColor: String(color), ...(show ? { dataActiveShow: show.source } : {}), ...hiddenIn(built, i),
  }, [span(['active-chart-swatch', `active-chart-c${color}`], []), span(['active-chart-label'], content)])));
}

/** The box of the drawing, which is added after sanitizing, with the texts at its axes. */
function plot({ options, built }: LineView, { toHast }: LineFigureContext): ElementContent {
  return element('div', { className: ['active-line-plot'], ariaHidden: 'true' }, [
    element('div', { className: ['active-line-y'] }, (built?.yLabels ?? []).map(toHast)),
    element('div', { className: ['active-line-graph'] }),
    element('div', { className: ['active-line-x'] }, (built?.xLabels ?? []).map(toHast)),
    ...(options.xlabel !== undefined ? [element('div', { className: ['active-line-xlabel'] }, [text(options.xlabel)])] : []),
  ]);
}

/** One column for x and one for each series. The stylesheet hides it from view until "Show data" is opened. */
function dataTable({ node, title, options, series, built }: LineView, { repeatLabel, toHast }: LineFigureContext): ElementContent {
  const { x } = options, xformat = node.attributes?.xformat;
  return element('table', {}, [
    element('caption', {}, repeatLabel(title.content, node)),
    element('thead', {}, [element('tr', {}, [
      element('th', { scope: 'col', ...(x !== undefined ? { dataActiveCell: x } : {}), ...(xformat !== undefined ? { dataActiveFormat: xformat ?? '' } : {}) }, [text(xHeader(options))]),
      ...series.map(({ value, content, node: line }, i) => element('th', { scope: 'col', dataActiveCell: value, ...hiddenIn(built, i) }, repeatLabel(content, line))),
    ])]),
    element('tbody', {}, (built?.rows ?? []).map(toHast)),
  ]);
}
