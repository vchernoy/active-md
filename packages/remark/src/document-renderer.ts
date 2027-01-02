import type { Format, Limits, Program, ScalarResult } from '@vchernoy/calc';
import type { Root } from 'mdast';
import type { VFile } from 'vfile';
import { cellText, type CellUnits } from './cell-text.js';
import { createChartContexts } from './chart-contexts.js';
import { createChartHelpers } from './chart-helpers.js';
import { createChartLabelRenderers } from './chart-labels.js';
import type { Conditions } from './conditions.js';
import { CALLOUTS } from './container-directives.js';
import { createControlExpressions } from './control-expressions.js';
import { createControlLabelRenderer } from './control-labels.js';
import { isChoice } from './control-nodes.js';
import { createControlRenderers } from './control-renderers.js';
import { SHOWS_MISSING, type Directive, type DirectiveBaseContext, type ReportFn, type Session } from './directive-context.js';
import { createDirectiveRecovery } from './directive-recovery.js';
import { createDirectiveRenderer, type DirectiveRendererContext } from './directive-renderer.js';
import { at, createDirectiveReporter } from './document-report.js';
import { createErrorNotes } from './error-notes.js';
import { MAX_GRID_CELLS } from './grid-cells.js';
import { renderMath, type MathContext } from './math-directives.js';
import { MISSING_TEXT } from './number-results.js';
import { MAX_NUMBERLINE_ITEMS } from './numberline-drawing.js';
import { PageLimit } from './page-limit.js';
import { walk } from './plugin-helpers.js';
import type { ProgramInputs } from './program-inputs.js';
import { StringOutput } from './string-output.js';
import { createWhenRenderer } from './when-directives.js';

export type DocumentRendererContext = {
  file: VFile;
  options: { limits?: Limits; locale?: string };
  program: Program;
  session: Session;
  inputs: ProgramInputs;
  seeds: ReadonlySet<string>;
  /** Quiz directives, which wait until the whole quiz is checked (quiz-publish.ts). */
  quizNodes: DirectiveRendererContext['quizNodes'];
  conditions: Conditions;
  report: ReportFn;
};

/**
 * Renders every directive and formula of one document, in document order. The order matters: the families share limits
 * (label expressions, text, bars, table cells), and a control is checked against the earlier controls of its input.
 */
export function createDocumentRenderer(ctx: DocumentRendererContext) {
  const { file, options, program, session, inputs, seeds, quizNodes, conditions } = ctx;
  const { locale } = options;
  const { isVisible } = conditions;
  const { report, within } = createDirectiveReporter(ctx.report);
  const base: DirectiveBaseContext = { at, report, isVisible };

  // Two of the limits that the families share; chart-contexts.ts owns those of the charts and tables.
  const renderLimits = { labelExpressions: 0 };
  const textOutput = new StringOutput();

  const show = (result: ScalarResult, format: Format, units?: CellUnits): string =>
    result.kind === 'none' ? MISSING_TEXT : result.kind === 'string' ? result.value : result.kind === 'value' ? cellText(result.value, format, locale, units) : `⚠ ${result.message}`;
  const notes = createErrorNotes({ program, isVisible, report });
  const { showError } = notes;
  const { readsInput, constantControlValue } = createControlExpressions({ program, session, options, inputDependent: inputs.dependent });
  const labelCtx = { file, session, options, renderLimits, textOutput, readsInput, at, report };
  const controlLabel = createControlLabelRenderer(labelCtx);
  const chartLabels = createChartLabelRenderers({ ...labelCtx, controlLabel, showsMissing: SHOWS_MISSING, show });
  const chartHelpers = createChartHelpers({ session, controlLabel, chartLabel: chartLabels.chartLabel });
  const { liveAttribute, formatAttribute, titleOf, caption } = chartHelpers;
  const { recoverDirective, restoreSource } = createDirectiveRecovery({ file, conditions, at, report });
  const controls = createControlRenderers({
    ...base, ...notes, file, program, session, locale, inputs, seeds, controlLabel, titleOf, constantControlValue, restoreSource,
  });
  const visuals = { ...base, ...notes, locale, constantControlValue, formatAttribute, titleOf, liveAttribute, caption };
  const directive = createDirectiveRenderer({
    ...controls.renderers,
    ...createChartContexts({
      ...base, ...notes, ...chartHelpers, ...chartLabels, file, program, session, locale, renderLimits, textOutput, controlLabel, constantControlValue,
    }),
    quizNodes, isChoice, showError, recoverDirective,
    renderWhen: createWhenRenderer({ ...base, file, session, conditions }),
    visualCtx: { ...visuals, gridCells: new PageLimit(MAX_GRID_CELLS, 'grid cells') },
    numberlineCtx: { ...visuals, controlLabel, numberlineItems: new PageLimit(MAX_NUMBERLINE_ITEMS, 'number-line ticks and marks') },
    flowCtx: { ...base, file, session, limits: renderLimits, showsMissing: SHOWS_MISSING, controlLabel, show },
    valueCtx: { ...base, file, session, textOutput, showsMissing: SHOWS_MISSING, showError, liveAttribute, show },
    containerCtx: { titles: CALLOUTS },
  });
  const mathCtx: MathContext = { ...base, file, session, locale, showsMissing: SHOWS_MISSING };

  return {
    render(tree: Root): void {
      walk(tree, (node, parent, index) => {
        if (node.type === 'textDirective' || node.type === 'leafDirective' || node.type === 'containerDirective') {
          return within(node, () => directive(node as Directive, parent, index));
        }
        if (node.type === 'math' || node.type === 'inlineMath') renderMath(node, mathCtx);
        return undefined;
      });
    },
    showError,
    restoreSource,
    disabledCheck: controls.disabledCheck,
    checkOptionRanges: controls.checkOptionRanges,
  };
}
