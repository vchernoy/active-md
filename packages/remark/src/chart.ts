/**
 * Pie and bar charts (#143, #160, #364): shared by the server render and the browser runtime. Pure: numbers in, text and
 * SVG geometry out. The SVG is built only from computed numbers and fixed class names, never from
 * document text, so it can be inserted after sanitizing (like KaTeX output).
 *
 * This is the public entry `@vchernoy/remark-active/chart`; each part has a module of its own.
 */
export { MISSING_TEXT, type NumberResult } from './number-results.js';
export { CHART_COLORS, parseSliceColor, sliceColor } from './chart-colors.js';
export { MAX_BAR_ITEMS, MAX_BARS, MAX_SEGMENTS, MAX_SLICES } from './chart-limits.js';
export { NOTHING_SHOWN, shownBy } from './chart-values.js';

/* Pies. */
export { pieState, type PieState } from './pie-state.js';
export { PIE_LABELS, pieTexts, type PieLabels, type PieText } from './pie-texts.js';
export { pieShapes, pieSvg, type PieShape } from './pie-drawing.js';

/* Bars: horizontal or vertical, on one shared scale. */
export { barState, type BarState } from './bar-state.js';
export { BAR_LABELS, STACK_LABELS, barTextHidden, barTexts, type BarLabels, type StackLabels } from './bar-texts.js';
export { MIN_BAR_WIDTH, barLayout, shownBarLayout, type BarLayout } from './bar-layout.js';
export { BAR_DIRECTIONS, barRect, barSvg, stackSvg, zeroLine, type BarDirection } from './bar-drawing.js';

/* Stacked bars. */
export { BAR_STACKS, stackState, type BarStack, type StackState } from './stack-state.js';
export { stackLayout, type StackLayout, type StackPart } from './stack-layout.js';
export { stackTexts, type StackTexts } from './stack-texts.js';
