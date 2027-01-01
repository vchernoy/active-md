import type { Program } from '@vchernoy/calc';
import type { VFile } from 'vfile';
import type { BarsContext } from './bar-directives.js';
import type { createChartHelpers } from './chart-helpers.js';
import type { createChartLabelRenderers } from './chart-labels.js';
import type { createControlLabelRenderer } from './control-labels.js';
import { SHOWS_MISSING, type ConstantControlValueFn, type DirectiveBaseContext, type RowsDirectiveContext, type Session } from './directive-context.js';
import type { createErrorNotes } from './error-notes.js';
import { renderGeneratedBars, type GeneratedBarsContext } from './generated-bar-directives.js';
import { createGeneratorHelpers } from './generator-helpers.js';
import type { StringOutput } from './generator.js';
import type { LineContext } from './line-directives.js';
import type { PieContext } from './pie-directives.js';
import type { TableContext } from './table-directives.js';

export type ChartContextDeps = DirectiveBaseContext
  & Pick<ReturnType<typeof createErrorNotes>, 'showError'>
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
    file, program, session, locale, renderLimits, textOutput, controlLabel, constantControlValue, showError, at, report, isVisible,
    liveAttribute, titleOf, formatAttribute, caption, chartTitle, chartLabel, repeatLabel,
  } = ctx;
  let barItems = 0;
  let tableCells = 0;
  const base = { file, locale, session, at, report, isVisible };
  const rows: RowsDirectiveContext = { ...base, ...createGeneratorHelpers({ program, constantControlValue, isVisible, report, at }) };

  const pieCtx: PieContext = { ...base, showsMissing: SHOWS_MISSING, showError, chartTitle, chartLabel, liveAttribute, caption };
  const lineCtx: LineContext = {
    ...rows, formatAttribute, constantControlValue, chartTitle, chartLabel, liveAttribute, caption, repeatLabel,
    get tableCells() { return tableCells; },
    set tableCells(value) { tableCells = value; },
  };
  const tableCtx: TableContext = {
    ...rows, textOutput, formatAttribute, titleOf, controlLabel,
    get tableCells() { return tableCells; },
    set tableCells(value) { tableCells = value; },
  };
  const generatedBarsCtx: GeneratedBarsContext = {
    ...rows, file, limits: renderLimits, textOutput, constantControlValue, chartTitle, controlLabel, caption,
    get barItems() { return barItems; },
    set barItems(value) { barItems = value; },
  };
  const barsCtx: BarsContext = {
    ...base, showsMissing: SHOWS_MISSING, showError, constantControlValue, chartTitle, chartLabel, liveAttribute, caption,
    generatedBarsChart: node => renderGeneratedBars(node, generatedBarsCtx),
    get barItems() { return barItems; },
    set barItems(value) { barItems = value; },
  };
  return { pieCtx, lineCtx, tableCtx, barsCtx };
}
