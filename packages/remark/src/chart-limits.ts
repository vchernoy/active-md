import { CHART_COLORS } from './chart-colors.js';

/* How much one chart, and one page, can draw. */

export const MAX_SLICES = 24;
export const MAX_BARS = 24;
/** At most this many segments in a stacked bar (one per chart color). */
export const MAX_SEGMENTS = CHART_COLORS;
/** Bars and segments in one document, all bar charts together: a plain bar counts 1, a stacked bar its segments. */
export const MAX_BAR_ITEMS = 2000;
