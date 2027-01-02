import type { CompiledRows, ScalarResult } from '@vchernoy/calc';
import type { ContainerDirective } from 'mdast-util-directive';
import { BARS_OPTIONS, barsOptionProperties, readBarsOptions } from './bar-options.js';
import type { ChartProblem } from './chart-items.js';
import { MAX_BAR_ITEMS } from './chart.js';
import type { CaptionFn, ChartTitleFn, ConstantControlValueFn, NodePosition, RowsDirectiveContext } from './directive-context.js';
import { generatedBarsFigure } from './generated-bar-figure.js';
import { partOfCell, partOfProblem } from './generated-bar-places.js';
import { readBarsTemplate, templateLines, type BarsTemplateContext } from './generated-bar-template.js';
import { GENERATOR_KEYS, barsCells, barsLabelCells, barsMissingCells, generatedBars, rowCapacity, type BarsTemplate, type StringOutput } from './generator.js';
import type { BarLines } from './stacked-bars.js';

/** Document-owned counters and string output are shared with every other renderer. */
export type GeneratedBarsContext = RowsDirectiveContext & BarsTemplateContext & {
  barItems: number;
  textOutput: StringOutput;
  constantControlValue: ConstantControlValueFn;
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
  const shown = ctx.isVisible(node);
  const fail = (message: string, where: NodePosition = node) => {
    if (shown) ctx.report({ message, severity: 'error' }, ctx.at(where));
    node.data = { hName: 'span', hProperties: { className: ['active-error'], role: 'note' }, hChildren: [{ type: 'text', value: `⚠ ${message}` }] };
    node.children = [];
  };
  if (Object.keys(attrs).some(key => ![...GENERATOR_KEYS, ...BARS_OPTIONS].includes(key))) return fail('a generated bars chart accepts only from, next, rows, until, limit, every, labels, format, max, direction and stack');
  const gen = ctx.generatorOf(attrs, 'bars chart');
  if (typeof gen === 'string') return fail(gen);
  const lines = templateLines(node);
  if ('problem' in lines) return fail(lines.problem, lines.where);
  const options = readBarsOptions(attrs, lines.segments.length > 0, 'the ::bar line', ctx.constantControlValue);
  if (typeof options === 'string') return fail(options);
  const title = ctx.chartTitle(node, shown);
  if (!title.content.length) return fail('bars needs a nonempty bracket title, e.g. :::bars[Monthly costs]');
  // The title in messages is a live title's source (#392); the list's aria-label has its current text.
  const name = `bars "${title.name}"`;
  const capacity = rowCapacity(gen.limit, gen.every);
  const template = readBarsTemplate(lines, capacity, ctx);
  if ('problem' in template) return fail(template.problem, template.where);

  // Only the label placeholders, the first cells, may be strings (#605).
  const rows = ctx.session.compileRows({ ...ctx.rowsSpec(gen, barsCells(template)), displayColumns: barsLabelCells(template), missing: barsMissingCells(template) });
  const chain = ctx.chainProblem(rows);
  if (chain) return fail(`${name}: ${chain}`);
  const problem = cellProblem(rows, template, lines);
  if (problem) return fail(`${name}, ${problem.problem}`, problem.where);
  const cost = capacity * (template.segments?.length ?? 1);
  if (ctx.barItems + cost > MAX_BAR_ITEMS) {
    const message = `document exceeds ${MAX_BAR_ITEMS} bars and segments in total (this generated chart can show ${cost})`;
    if (!shown) ctx.report({ message, severity: 'error' }, ctx.at(node));
    return fail(message);
  }
  ctx.barItems += cost;
  ctx.warnRowShadow(node, 'chart');

  const result = shown ? rows.evaluate(gen.limit, gen.every) : undefined;
  const hasUntil = gen.until !== undefined;
  const built = result && generatedBars(template, result, { ...options, locale: ctx.locale, limit: gen.limit, hasUntil }, ctx.textOutput);
  if (result) {
    ctx.reportRows(node, name, result, gen.limit, hasUntil);
    ctx.reportRowsLength(node, name, rows, gen);
  }
  if (built?.problem) {
    const { what, where } = partOfProblem(template, lines, built.problem);
    ctx.report({ message: `${name}, ${what} (row ${built.problem.row + 1}): ${built.problem.message}`, severity: 'error' }, ctx.at(where));
  }
  node.children = [];
  node.data = generatedBarsFigure({
    title: title.text, caption: ctx.caption(title), options: barsOptionProperties(attrs, options), rows: ctx.rowProperties(gen), template, stack: options.stack, built,
  }, ctx.toHast);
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
