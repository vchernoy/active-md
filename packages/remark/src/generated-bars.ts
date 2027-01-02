import type { RowsResult, ScalarResult } from '@vchernoy/calc';
import { readBarsCells, type BarsTemplate } from './bars-cells.js';
import { failedShow, rowProblem, type BarsOptions, type BarsProblem, type BarsRow, type GeneratedBars } from './bars-rows.js';
import { NOTHING_SHOWN } from './chart-values.js';
import { plainBars } from './generated-plain-bars.js';
import { rowsStatus } from './generated-rows.js';
import { stackedBars } from './generated-stacked-bars.js';
import { labelText } from './row-label.js';
import { StringOutput } from './string-output.js';

/** The first label that failed, or else the first show=. */
function labelOrShowProblem(rows: readonly BarsRow[]): BarsProblem | undefined {
  for (const row of rows) if (row.label.error !== undefined) return rowProblem(row, 'label', row.label.error);
  for (const row of rows) {
    const show = failedShow(row);
    if (show) return rowProblem(row, 'show', show.message, show.segment);
  }
  return undefined;
}

/**
 * Builds a generated chart's rows from the generator's result. Labels, values and show= come from
 * `result.cells` in `barsCells` order. Hidden bars and segments, errors and texts follow the
 * written charts' rules (#160, #364).
 */
export function generatedBars(t: BarsTemplate, result: RowsResult<ScalarResult>, o: BarsOptions, output = new StringOutput(), view?: object): GeneratedBars {
  const rows = result.cells.map((cells, i): BarsRow => {
    const { label, ...results } = readBarsCells(t, cells);
    return { row: result.shown[i]!, label: labelText(t.label, label, o.locale, output, view), ...results };
  });
  const chart = t.segments ? stackedBars(rows, t.segments, o) : plainBars(rows, t.color, o);
  // A value that failed leaves the chart without bars, so it is named before a label or a show=.
  const problem = chart.problem ?? labelOrShowProblem(rows);
  return { ...chart, status: rowsStatus(result.end, o.limit, o.hasUntil) || (chart.empty ? NOTHING_SHOWN : ''), ...(problem ? { problem } : {}) };
}
