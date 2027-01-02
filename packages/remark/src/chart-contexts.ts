import type { Program } from '@vchernoy/calc';
import type { VFile } from 'vfile';
import type { BarsContext } from './bar-directives.js';
import type { createChartHelpers } from './chart-helpers.js';
import type { createChartLabelRenderers } from './chart-labels.js';
import type { createControlLabelRenderer } from './control-labels.js';
import { SHOWS_MISSING, type ConstantControlValueFn, type DirectiveBaseContext, type RowsDirectiveContext, type Session } from './directive-context.js';
import { MAX_BAR_ITEMS } from './chart.js';
import type { createErrorNotes } from './error-notes.js';
import { renderGeneratedBars, type GeneratedBarsContext } from './generated-bar-directives.js';
import { createGeneratorHelpers } from './generator-helpers.js';
import type { StringOutput } from './generator.js';
import { MAX_TABLE_CELLS } from './generated-table.js';
import type { LineContext } from './line-directives.js';
import { PageLimit } from './page-limit.js';
import type { PieContext } from './pie-directives.js';
import type { TableContext } from './table-directives.js';

export type ChartContextDeps = DirectiveBaseContext
  & Pick<ReturnType<typeof createErrorNotes>, 'showError' | 'failBlock' | 'overLimit'>
  & ReturnType<typeof createChartHelpers>
  & ReturnType<typeof createChartLabelRenderers> & {
    file: VFile;
    program: Program;
    session: Session;
    locale: string | undefined;
    /** The document's counts of label expressions and of Calc text, which other families use too. */
    renderLimits: { labelExpressions: number };
    textOutput: StringOutput;
    controlLabel: ReturnType<typeof createControlLabelRenderer>;
    constantControlValue: ConstantControlValueFn;
  };

/**
 * What the chart and table families need to render. It owns the two counts that they share, so that a page's limits on
 * bars and on table cells hold for all its charts and tables together.
 */
export function createChartContexts(ctx: ChartContextDeps) {
  const {
    file, program, session, locale, renderLimits, textOutput, controlLabel, constantControlValue, showError, failBlock, overLimit, at, report, isVisible,
    liveAttribute, titleOf, formatAttribute, caption, chartTitle, chartLabel, repeatLabel,
  } = ctx;
  const barItems = new PageLimit(MAX_BAR_ITEMS, 'bars and segments');
  const tableCells = new PageLimit(MAX_TABLE_CELLS, 'generated table cells');
  const base = { file, locale, session, at, report, isVisible };
  const rows: RowsDirectiveContext = { ...base, failBlock, overLimit, ...createGeneratorHelpers({ program, constantControlValue, isVisible, report, at }) };

  const pieCtx: PieContext = { ...base, showsMissing: SHOWS_MISSING, failBlock, chartTitle, chartLabel, liveAttribute, caption };
  const lineCtx: LineContext = {
    ...rows, tableCells, formatAttribute, constantControlValue, chartTitle, chartLabel, liveAttribute, caption, repeatLabel,
  };
  const tableCtx: TableContext = { ...rows, tableCells, textOutput, formatAttribute, titleOf, controlLabel };
  const generatedBarsCtx: GeneratedBarsContext = {
    ...rows, file, barItems, limits: renderLimits, textOutput, constantControlValue, chartTitle, controlLabel, caption,
  };
  const barsCtx: BarsContext = {
    ...base, failBlock, overLimit, barItems, showsMissing: SHOWS_MISSING, constantControlValue, chartTitle, chartLabel, liveAttribute, caption,
    generatedBarsChart: node => renderGeneratedBars(node, generatedBarsCtx),
  };
  return { pieCtx, lineCtx, tableCtx, barsCtx };
}
