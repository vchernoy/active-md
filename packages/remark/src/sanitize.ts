import type { Root } from 'hast';
import { defaultSchema } from 'rehype-sanitize';
import type { Options as Schema } from 'rehype-sanitize';
import { visit } from 'unist-util-visit';

const ACTIVE = ['dataActiveUnfinished', 'dataActiveWhenConstant', 'dataActiveWhen', 'dataActiveWhenId', 'dataActiveWhenDisabled', 'dataActiveWhenError', 'dataActiveInput', 'dataActiveValue', 'dataActiveFormat', 'dataActiveTex', 'dataActiveDisplay', 'dataActiveCalc', 'dataActiveCalcLines', 'dataActiveSelections', 'dataActiveFor', 'dataActiveWidget', 'dataActiveError',
  'dataActiveApply', 'dataActiveRequire', 'dataActiveMessage', 'dataActiveDisabled', 'dataActiveDisabledDefault', 'dataActiveDisabledError',
  // Quiz controls (#48): identities only; answers stay in the manifest.
  // Pie charts (#143): chart kind, slice expressions and label options; the SVG is added after sanitizing.
  'dataActiveChart', 'dataActiveSlice', 'dataActivePieLabels', 'dataActivePieDigits', 'dataActivePieShare', 'dataActivePieShares', 'dataActivePieColors',
  // Bar charts (#160): bar expressions and colors, label options, scale and values; the SVG is added after sanitizing.
  'dataActiveBar', 'dataActiveBarColor', 'dataActiveBarLabels', 'dataActiveBarMax', 'dataActiveBarValues',
  // Vertical and stacked bars, and show= on bars, segments and slices (#364).
  'dataActiveBarDirection', 'dataActiveBarStack', 'dataActiveSegment', 'dataActiveShow',
  // Generated rows (#365): the generator's expressions and constant limits, a table column's expression, a bar label template (JSON text, checked strictly by the runtime).
  'dataActiveRowFrom', 'dataActiveRowNext', 'dataActiveRowRows', 'dataActiveRowUntil', 'dataActiveRowLimit', 'dataActiveRowEvery', 'dataActiveRowLabel', 'dataActiveRowShow', 'dataActiveCell', 'dataActiveSortBy', 'dataActiveOrder',
  // Units on a table column (#607): literal text, written into cells as text nodes only.
  'dataActiveCellPrefix', 'dataActiveCellSuffix',
  // Tone conditions on a table column (#605): calc expressions, as on :value.
  'dataActiveCellGood', 'dataActiveCellBad',
  // Units on :value (#635), the same literal texts.
  'dataActiveValuePrefix', 'dataActiveValueSuffix',
  // Generated line charts (#365): the shown values as numbers (checked strictly before the SVG is drawn after sanitizing).
  'dataActiveLineValues',
  // Flowcharts (#162): highlight expressions, edge indexes, grid size and edge cells (numbers); the SVG is added after sanitizing.
  'dataActiveFlowOn', 'dataActiveFlowEdge', 'dataActiveFlowSize', 'dataActiveFlowEdges', 'dataActiveFlowDirection',
  // Number lines, meters, grids, shapes and tone (#167–#171): constant layout, live expressions, and the drawing as
  // JSON, which rehypeActivePies checks strictly (isDrawing) before turning it into SVG.
  'dataActiveSvg', 'dataActiveMin', 'dataActiveMax', 'dataActiveTicks', 'dataActivePoint', 'dataActiveFrom', 'dataActiveTo', 'dataActiveColor',
  'dataActiveMeter', 'dataActiveGrid', 'dataActiveGridTotal', 'dataActiveShape', 'dataActiveArgs', 'dataActiveLabels', 'dataActiveGood', 'dataActiveBad',
  'dataActiveQuestion', 'dataActiveAnswer', 'dataActiveChoice', 'dataActiveQuizGroup', 'dataActiveQuizLabel', 'dataActiveQuizStart', 'dataActiveQuizRetake'];

/**
 * GitHub's sanitize schema plus the elements and attributes active-md emits.
 * KaTeX output is added after sanitizing, so MathML isn't listed here.
 */
export const activeSchema: Schema = {
  ...defaultSchema,
  // <picture>/<source> would fetch images on display; images become links instead (rehypeActiveImages).
  tagNames: [...(defaultSchema.tagNames ?? []).filter(t => t !== 'picture' && t !== 'source'), 'input', 'output', 'aside', 'label', 'select', 'option', 'fieldset', 'legend', 'button', 'figure', 'figcaption', 'meter', 'caption'],
  attributes: {
    ...defaultSchema.attributes,
    '*': [...(defaultSchema.attributes?.['*'] ?? []), ...ACTIVE, 'hidden', 'className', 'role', 'ariaLive', 'ariaLabel', 'ariaHidden', 'title'],
    // Image links (rehypeActiveImages); GitHub's schema otherwise allows only footnote classes on <a>.
    a: [
      ...(defaultSchema.attributes?.['a'] ?? []).filter(a => !(Array.isArray(a) && a[0] === 'className')),
      ['className', 'data-footnote-backref', 'active-image'],
      'rel',
    ],
    // Task-list checkboxes keep GitHub's rule (disabled checkbox) through remark-gfm; our inputs are number/range/radio.
    // Pie legends (#143) keep GitHub's task-list classes and add the chart's own.
    ul: [...(defaultSchema.attributes?.['ul'] ?? []).filter(a => !(Array.isArray(a) && a[0] === 'className')), ['className', 'contains-task-list', 'active-chart-legend', 'active-bars-list', 'active-bars-key', 'active-line-key', 'active-marks-list', 'active-flow-steps', 'active-visually-hidden']],
    li: [['className', 'task-list-item', 'active-chart-item', 'active-flow-step', 'active-flow-on'], 'dataActiveSlice', 'dataActiveBar', 'dataActiveBarColor', 'dataActiveShow', 'dataActiveFlowOn', 'dataActivePoint', 'dataActiveFrom', 'dataActiveTo', 'dataActiveColor'],
    // Only the fixed, inert opt-in marker from ordinary Python fences.
    code: [...(defaultSchema.attributes?.code ?? []), ['dataActiveHighlight', 'python']],
    meter: ['min', 'max', 'low', 'high', 'optimum', 'value'],
    select: ['multiple', 'size'],
    option: ['value', 'selected'],
    input: [['disabled', true], ['type', 'checkbox', 'number', 'range', 'radio', 'text'], 'checked', 'value', 'min', 'max', 'step', 'inputMode', 'role', 'ariaValueNow', 'ariaValueMin', 'ariaValueMax', 'ariaValueText', 'aria-description', 'autoComplete', 'dataActiveFormat'],
    // Quiz Check (#48) and apply buttons (#563): plain buttons, disabled until the runtime mounts.
    button: [['type', 'button'], ['disabled', true]],
  },
  // GitHub's schema forces every <input> to be a disabled checkbox; ours are live numeric controls.
  required: Object.fromEntries(Object.entries(defaultSchema.required ?? {}).filter(([tag]) => tag !== 'input')),
};

/** Match generated footnote fragments to the IDs that sanitizing will prefix. */
export function rehypeActiveFootnoteLinks() {
  return (tree: Root): void => {
    const prefix = activeSchema.clobberPrefix;
    if (!prefix) return;
    visit(tree, 'element', node => {
      const { href, dataFootnoteRef, dataFootnoteBackref } = node.properties;
      if (node.tagName === 'a' && (dataFootnoteRef !== undefined || dataFootnoteBackref !== undefined) && typeof href === 'string' && href.startsWith('#')) {
        node.properties.href = `#${prefix}${href.slice(1)}`;
      }
    });
  };
}
