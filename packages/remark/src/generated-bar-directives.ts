import type { CompiledRows, ScalarResult } from '@vchernoy/calc';
import type { ContainerDirective } from 'mdast-util-directive';
import { BARS_OPTIONS, barsOptionProperties, readBarsOptions } from './bar-options.js';
import { barsCells, barsLabelCells, barsMissingCells, type BarsTemplate } from './bars-cells.js';
import type { ChartProblem } from './chart-items.js';
import type { CaptionFn, ChartTitleFn, NodePosition } from './directive-context.js';
import { generatedBarsFigure } from './generated-bar-figure.js';
import { partOfCell, partOfProblem } from './generated-bar-places.js';
import { readBarsTemplate, templateLines, type BarsTemplateContext } from './generated-bar-template.js';
import { generatedBars } from './generated-bars.js';
import { GENERATOR_KEYS, rowCapacity, rowsSpec } from './generated-rows.js';
import { readGenerator, rowProperties } from './generator-attributes.js';
import { chainProblem } from './generator-problems.js';
import type { PageLimit } from './page-limit.js';
import type { RowsDirectiveContext } from './shown-rows.js';
import type { BarLines } from './stacked-bars.js';
import type { StringOutput } from './string-output.js';

/** Document-owned counters and string output are shared with every other renderer. */
export type GeneratedBarsContext = RowsDirectiveContext & BarsTemplateContext & {
  barItems: PageLimit;
  textOutput: StringOutput;
  chartTitle: ChartTitleFn;
  caption: CaptionFn;
};

/**
 * A generated :::bars (#365): the chart's one ::bar[Label {{row.…}}] line, with value= (plain) or followed by
 * ::segment lines (stacked), is the template of every row. The row count is live; everything else is as in a
 * written chart (#160, #364), whose rows these are, so the server draws them the same way.
 */
export function renderGeneratedBars(node: ContainerDirective, ctx: GeneratedBarsContext): void {
  const attrs = node.attributes ?? {};
  const fail = (message: string, where?: NodePosition) => ctx.failBlock(node, message, where);
  if (Object.keys(attrs).some(key => ![...GENERATOR_KEYS, ...BARS_OPTIONS].includes(key))) return fail('a generated bars chart accepts only from, next, rows, until, limit, every, labels, format, max, direction and stack');
  const gen = readGenerator(attrs, 'bars chart', ctx.constantControlValue);
  if (typeof gen === 'string') return fail(gen);
  const lines = templateLines(node);
  if ('problem' in lines) return fail(lines.problem, lines.where);
  const options = readBarsOptions(attrs, lines.segments.length > 0, 'the ::bar line', ctx.constantControlValue);
  if (typeof options === 'string') return fail(options);
  const title = ctx.chartTitle(node, ctx.isVisible(node));
  if (!title.content.length) return fail('bars needs a nonempty bracket title, e.g. :::bars[Monthly costs]');
  // The title in messages is a live title's source (#392); the list's aria-label has its current text.
  const name = `bars "${title.name}"`;
  const capacity = rowCapacity(gen.limit, gen.every);
  const template = readBarsTemplate(lines, capacity, ctx);
  if ('problem' in template) return fail(template.problem, template.where);

  // Only the label placeholders, the first cells, may be strings (#605).
  const rows = ctx.session.compileRows({ ...rowsSpec(gen, barsCells(template)), displayColumns: barsLabelCells(template), missing: barsMissingCells(template) });
  const chain = chainProblem(rows);
  if (chain) return fail(`${name}: ${chain}`);
  const problem = cellProblem(rows, template, lines);
  if (problem) return fail(`${name}, ${problem.problem}`, problem.where);
  const tooMany = ctx.barItems.take(capacity * (template.segments?.length ?? 1), 'generated chart');
  if (tooMany) return ctx.overLimit(node, tooMany);

  ctx.warnRowShadow(node, 'chart');
  const result = ctx.showRows(node, name, rows, gen);
  const built = result && generatedBars(template, result, { ...options, locale: ctx.locale, limit: gen.limit, hasUntil: gen.until !== undefined }, ctx.textOutput);
  if (built?.problem) {
    const { what, where } = partOfProblem(template, lines, built.problem);
    ctx.report({ message: `${name}, ${what} (row ${built.problem.row + 1}): ${built.problem.message}`, severity: 'error' }, ctx.at(where));
  }
  node.children = [];
  node.data = generatedBarsFigure({
    title: title.text, caption: ctx.caption(title), options: barsOptionProperties(attrs, options), rows: rowProperties(gen), template, stack: options.stack, built,
  });
}

/** What is wrong with an expression of the template, if anything. The problem of a value or a show condition is named before the label's. */
function cellProblem(rows: CompiledRows<ScalarResult>, template: BarsTemplate, lines: BarLines): ChartProblem | undefined {
  const labelCells = barsLabelCells(template);
  const problems = rows.problems.flatMap(({ part, diagnostic }) => (typeof part === 'number' ? [{ cell: part, message: diagnostic.message }] : []));
  const first = problems.find(({ cell }) => cell >= labelCells) ?? problems[0];
  if (first) {
    const { what, where } = partOfCell(template, lines, first.cell);
    return { problem: `${what}: ${first.message}`, where };
  }
  const placeholders = template.label.filter(part => typeof part !== 'string');
  if ([...rows.stringColumns ?? []].some(i => placeholders[i]!.format !== undefined)) return { problem: 'label: format requires a number', where: lines.bar };
  return undefined;
}
