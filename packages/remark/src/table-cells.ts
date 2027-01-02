import { toneCells } from './cell-tone.js';
import type { Column } from './table-columns.js';

/**
 * What each row is computed from: the value of every column, then the tone conditions and last the sort key, which the page
 * doesn't show. So they have the same row, dependencies and limits as the values. A column shows a missing number (#547); a
 * condition and the key decide something, so they refuse one.
 */
export function rowCells(columns: readonly Column[], sortBy: string | undefined): { cells: string[]; displayColumns: number; missing: number } {
  const cells = [...columns.map(c => c.expression), ...toneCells(columns.map(c => c.tone)), ...(sortBy !== undefined ? [sortBy] : [])];
  return { cells, displayColumns: columns.length, missing: columns.length };
}
