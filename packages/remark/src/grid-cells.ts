export const MAX_GRID = 400;
/** Grid cells in one document, all grids together: each cell is an element in the HTML. */
export const MAX_GRID_CELLS = 2000;

/** How many cells are filled: rounded and clamped to 0..total; a message for a non-finite value. */
export function gridFilled(value: number, total: number): number | string {
  if (!Number.isFinite(value)) return 'filled must be a finite number';
  return Math.min(total, Math.max(0, Math.round(value)));
}
