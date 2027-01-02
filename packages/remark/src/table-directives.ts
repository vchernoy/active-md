import type { ContainerDirective } from 'mdast-util-directive';
import type { Directive, NodePosition } from './directive-context.js';
import { rowCapacity, rowsSpec } from './generated-rows.js';
import { generatedTable } from './generated-table.js';
import { chainProblem } from './generator-problems.js';
import type { PageLimit } from './page-limit.js';
import type { RowsDirectiveContext } from './shown-rows.js';
import type { StringOutput } from './string-output.js';
import { rowCells } from './table-cells.js';
import { readColumns, type ColumnsContext } from './table-columns.js';
import { tableFigure } from './table-figure.js';
import { readTableOptions, type TableOptionsContext } from './table-options.js';
import { columnProblem, shownProblems } from './table-problems.js';

/** What `:::table` needs; `tableCells` and `textOutput` are counts that the whole document shares (#775). */
export type TableContext = RowsDirectiveContext & TableOptionsContext & ColumnsContext & {
  tableCells: PageLimit;
  textOutput: StringOutput;
  titleOf: (node: Directive) => string;
};

/**
 * :::table[Title]{from next until? limit every? format? sortBy? order? caption?} with ::col[Header]{value=… format? prefix? suffix? good? bad?}
 * children (#365): generated rows from Calc. The row count is live; columns, format, limit and sort key are
 * constant. Each cell reads `row`. prefix and suffix are literal texts around a numeric cell, and caption=hidden
 * keeps the title for assistive technology only (#607). good and bad are conditions over row, as on :value (#605).
 */
export function renderTable(node: ContainerDirective, ctx: TableContext): void {
  const attrs = node.attributes ?? {};
  const fail = (message: string, where?: NodePosition) => ctx.failBlock(node, message, where);
  const options = readTableOptions(attrs, ctx);
  if (typeof options === 'string') return fail(options);
  const { gen, sort } = options;
  const title = ctx.titleOf(node);
  if (!title) return fail('table needs a nonempty bracket title, e.g. :::table[Year by year]');
  const name = `table "${title}"`;
  const columns = readColumns(node.children.slice(1), options.format, ctx);
  if ('problem' in columns) return fail(columns.problem, columns.where);

  const row = rowCells(columns, sort?.by);
  const rows = ctx.session.compileRows({ ...rowsSpec(gen, row.cells), ...row });
  const chain = chainProblem(rows);
  if (chain) return fail(`${name}: ${chain}`);
  const problem = columnProblem(rows, columns);
  if (problem) return fail(`${name}, ${problem.problem}`, problem.where);
  const tooMany = ctx.tableCells.take(rowCapacity(gen.limit, gen.every) * row.cells.length, 'table');
  if (tooMany) return ctx.overLimit(node, tooMany);

  ctx.warnRowShadow(node, 'table');
  const result = ctx.showRows(node, name, rows, gen);
  const built = result && generatedTable(result, columns.map(c => c.format), ctx.locale, gen.limit, gen.until !== undefined, sort?.order, ctx.textOutput, undefined, columns.map(c => c.units), columns.map(c => c.tone));
  for (const { problem: message, where = node } of built ? shownProblems(rows, columns, built.errors) : []) {
    ctx.report({ message: `${name}, ${message}`, severity: 'error' }, ctx.at(where));
  }
  node.data = tableFigure({ title, spec: attrs.format, options, columns, built });
  node.children = [];
}
