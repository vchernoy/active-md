import type { CompiledRows, ScalarResult } from '@vchernoy/calc';
import type { ChartProblem } from './chart-items.js';
import type { GeneratedLine } from './generated-line.js';
import type { LineChartOptions } from './line-options.js';
import type { Series } from './line-series.js';

/** What is wrong with the expression for x or with that of a series, if anything. The cells are in `lineCells` order. */
export function lineCellProblem(rows: Pick<CompiledRows<ScalarResult>, 'problems'>, { x }: Pick<LineChartOptions, 'x'>, list: readonly Series[]): ChartProblem | undefined {
  for (const { part, diagnostic: { message } } of rows.problems) {
    if (typeof part !== 'number') continue;
    const series = list[part - (x !== undefined ? 1 : 0)];
    return series ? { problem: `series "${series.name}": ${message}`, where: series.node } : { problem: `x: ${message}` };
  }
  return undefined;
}

/** A problem that the rows have now, with the row it is in. A show= condition belongs to no row. */
export function lineRowProblem({ kind, series, row, message }: GeneratedLine['problems'][number], list: readonly Series[]): ChartProblem {
  if (kind === 'x') return { problem: `x (row ${row + 1}): ${message}` };
  const { name, node } = list[series]!;
  return { problem: `series "${name}"${kind === 'show' ? ': show' : ` (row ${row + 1})`}: ${message}`, where: node };
}
