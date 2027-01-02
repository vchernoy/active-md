/**
 * Number lines (#167), grids (#169) and shapes (#171): pure layout shared by the server render and the
 * browser runtime.
 *
 * This is the public entry `@vchernoy/remark-active/visuals`; each part has a module of its own.
 */
export { drawingSvg, isDrawing, type Drawing, type Shape } from './drawing.js';
export { colorOf } from './chart-colors.js';
export { MAX_TICKS, ticksOf } from './numberline-ticks.js';
export { MAX_MARKS, MAX_NUMBERLINE_ITEMS, numberLine, type Mark } from './numberline-drawing.js';
export { SHAPE_ARGS, SHAPE_LABEL, SHAPE_NAMES, shapeProblem, shapeText, thirdSide, type ShapeKind } from './shape-sizes.js';
export { shapeDrawing } from './shape-drawing.js';
export { MAX_GRID, MAX_GRID_CELLS, gridFilled } from './grid-cells.js';
