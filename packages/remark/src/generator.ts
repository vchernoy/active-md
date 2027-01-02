/**
 * Generated rows (#365): `from` / `next` (or `rows`, #517) / `until` / `limit` / `every` on
 * `:::table`, `:::bars` and `:::line`. Shared by the server render and the browser runtime, so both build the
 * same rows from the same results. Pure: results in, a neutral element tree and texts out. The
 * trees hold only fixed tag names, fixed class names, numbers and text: no document markup.
 *
 * This is the public entry `@vchernoy/remark-active/generator`; each part has a module of its own.
 */
export { GENERATOR_KEYS, MAX_ROWS, rowCapacity, rowsSource, rowsStatus, type Generator, type RowsSource } from './generated-rows.js';
export { attributeName, svgMarkup, type Piece, type SvgPiece } from './pieces.js';
export { STRING_OUTPUT_LIMIT, StringOutput } from './string-output.js';

/* Tables. */
export { MAX_UNIT_LENGTH, cellText, cellUnits, unitFits, unitText, type CellUnits } from './cell-text.js';
export { toneCells, type CellTone } from './cell-tone.js';
export { MAX_COLUMNS, MAX_TABLE_CELLS, generatedTable, type GeneratedTable } from './generated-table.js';

/* Bars: a label with {{expr | fmt}} placeholders for each row, and plain or stacked bars. */
export { labelText, parseLabelTemplate, type LabelPart, type RowLabel } from './row-label.js';
export { barsCells, barsLabelCells, barsMissingCells, type BarsTemplate } from './bars-cells.js';
export { type BarsOptions, type GeneratedBars } from './bars-rows.js';
export { generatedBars } from './generated-bars.js';

/* Line charts: one line per ::series over the generated rows. */
export { MAX_SERIES, lineCells, type LineTemplate } from './line-cells.js';
export { lineScale, niceStep, scaleAt, type LineScale } from './line-scale.js';
export { formatScale, scaleFloor, scaleLabels, stepFloor } from './value-axis.js';
export { xTicks } from './line-x-axis.js';
export { lineValuesAttribute, parseLineValues, type LineData } from './line-data.js';
export { lineDrawing } from './line-drawing.js';
export { generatedLine, type GeneratedLine, type LineOptions } from './generated-line.js';
