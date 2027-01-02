import type { ContainerDirective } from 'mdast-util-directive';
import type { ChartTitleFn, NodePosition } from './directive-context.js';
import { generatedLine } from './generated-line.js';
import { rowCapacity, rowsSpec } from './generated-rows.js';
import { chainProblem } from './generator-problems.js';
import { lineCells } from './line-cells.js';
import { lineFigure, type LineFigureContext } from './line-figure.js';
import { readLineOptions, type LineOptionsContext } from './line-options.js';
import { lineCellProblem, lineRowProblem } from './line-problems.js';
import { lineTemplate, readSeriesList, type SeriesContext } from './line-series.js';
import type { PageLimit } from './page-limit.js';
import type { RowsDirectiveContext } from './shown-rows.js';

/** What `:::line` needs. Its data table counts with the page's generated tables. */
export type LineContext = RowsDirectiveContext & LineOptionsContext & SeriesContext & LineFigureContext & {
  tableCells: PageLimit;
  chartTitle: ChartTitleFn;
};

/**
 * :::line[Title]{from next until? limit every? format? min? max? x? xformat? xlabel?} with 1–8
 * ::series[Label]{value=expr color? show?} children (#365): one line per series over the generated rows, on one
 * value axis. The plot is aria-hidden; a real data table (x, then each series) is the text alternative, visually
 * hidden until "Show data" is opened. The row count is live; the series, colors, limit and scale ends are constant.
 */
export function renderLine(node: ContainerDirective, ctx: LineContext): void {
  const fail = (message: string, where?: NodePosition) => ctx.failBlock(node, message, where);
  const options = readLineOptions(node.attributes ?? {}, ctx);
  if (typeof options === 'string') return fail(options);
  const { gen, format, xformat, min, max } = options;
  const shown = ctx.isVisible(node);
  const title = ctx.chartTitle(node, shown);
  if (!title.content.length) return fail('line needs a nonempty bracket title, e.g. :::line[Balance over time]');
  // The title in messages: a live title's source (#392).
  const name = `line "${title.name}"`;
  const series = readSeriesList(node.children.slice(1), shown, ctx);
  if ('problem' in series) return fail(series.problem, series.where);

  const template = lineTemplate(options.x, series);
  const rows = ctx.session.compileRows({ ...rowsSpec(gen, lineCells(template)), missing: true });
  const chain = chainProblem(rows);
  if (chain) return fail(`${name}: ${chain}`);
  const problem = lineCellProblem(rows, options, series);
  if (problem) return fail(`${name}, ${problem.problem}`, problem.where);
  // The data table is most of the HTML: charged like a generated table, x plus one column per series.
  const tooMany = ctx.tableCells.take(rowCapacity(gen.limit, gen.every) * (series.length + 1), 'line chart');
  if (tooMany) return ctx.overLimit(node, tooMany);

  ctx.warnRowShadow(node, 'line chart');
  const result = ctx.showRows(node, name, rows, gen);
  const built = result && generatedLine(template, result, series.map(({ show }) => show?.compiled.evaluate()), {
    draw: false, format, xformat, locale: ctx.locale, ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), limit: gen.limit, hasUntil: gen.until !== undefined,
  });
  for (const found of built?.problems ?? []) {
    const { problem: message, where = node } = lineRowProblem(found, series);
    ctx.report({ message: `${name}, ${message}`, severity: 'error' }, ctx.at(where));
  }
  node.data = lineFigure({ node, title, options, series, built }, ctx);
  node.children = [];
}
