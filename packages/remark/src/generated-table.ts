import type { Format, RowsResult, ScalarResult } from '@vchernoy/calc';
import { cellText, type CellUnits } from './cell-text.js';
import { checkTone, toneConditions, type CellTone, type Tone } from './cell-tone.js';
import { rowsStatus } from './generated-rows.js';
import { MISSING_TEXT } from './number-results.js';
import type { Piece } from './pieces.js';
import { STRING_OUTPUT_LIMIT, StringOutput } from './string-output.js';

/** Columns of one generated table. */
export const MAX_COLUMNS = 12;
/** Cells of all generated tables of a document together: each counts its shown-row capacity times its columns (tone conditions and a sort key included). */
export const MAX_TABLE_CELLS = 4000;

/** `errors`: the first problem of each column, and of each of its tone conditions (`tone`). */
export type GeneratedTable = { rows: Piece[]; status: string; errors: { column: number; row: number; message: string; tone?: 'good' | 'bad' }[] };
type TableError = GeneratedTable['errors'][number];

/** One cell. `result`: as the budget for Calc text left it. */
function tableCell(result: ScalarResult, rowHeader: boolean, format: Format, locale: string | undefined, units: CellUnits | undefined, tone: Tone | undefined): Piece {
  const text = result.kind === 'string' ? result.value : result.kind === 'value' ? cellText(result.value, format, locale, units) : result.kind === 'none' ? MISSING_TEXT : `⚠ ${result.message}`;
  const className = result.kind === 'error' ? ['active-error', ...(result.message === STRING_OUTPUT_LIMIT ? ['active-text-limit'] : [])]
    : tone && result.kind !== 'none' ? [`active-tone-${tone}`] : undefined;
  return {
    tag: rowHeader ? 'th' : 'td',
    props: { ...(result.kind === 'string' ? { dir: 'auto' } : {}), ...(rowHeader ? { scope: 'row' } : {}), ...(className ? { className } : {}) },
    children: [text],
  };
}

/** The rows in the order of their keys, the last cell of each result, or the first key that is no number. Equal keys keep the order of the source. */
function sortRows(rows: readonly Piece[], result: RowsResult<ScalarResult>, order: 'asc' | 'desc'): Piece[] | TableError {
  const keyed = [];
  for (const [i, cells] of result.cells.entries()) {
    const key = cells[cells.length - 1]!;
    if (key.kind !== 'value') return { column: cells.length - 1, row: result.shown[i]!, message: key.kind === 'error' ? key.message : 'sortBy needs a number' };
    keyed.push({ key: key.value, row: rows[i]! });
  }
  return keyed.sort((a, b) => (order === 'asc' ? a.key - b.key : b.key - a.key)).map(k => k.row);
}

/**
 * Build each `<tr>` with a row header first. An error cell shows `⚠ message` and a missing number (#547) —, without
 * the column's units; a string cell has none either. With tones (one entry per column), the results of `toneCells` follow the columns';
 * bad wins over good, and an error in either condition, or a missing number, gives no tone, as on `:value`. With order, the final cell of
 * each result is a hidden numeric key.
 */
export function generatedTable(result: RowsResult<ScalarResult>, formats: readonly Format[], locale: string | undefined, limit: number, hasUntil: boolean, order?: 'asc' | 'desc', output = new StringOutput(), view?: object, units?: readonly (CellUnits | undefined)[], tones?: readonly (CellTone | undefined)[]): GeneratedTable {
  const errors: TableError[] = [];
  const note = (error: TableError) => { if (!errors.some(e => e.column === error.column && e.tone === error.tone)) errors.push(error); };
  const conditions = tones && toneConditions(tones);
  const rows = result.cells.map((cells, r): Piece => {
    const row = result.shown[r]!;
    const columns = tones ? cells.slice(0, tones.length) : order ? cells.slice(0, -1) : cells;
    return {
      tag: 'tr',
      children: columns.map((raw, column): Piece => {
        const cell = output.accept(raw, view);
        if (cell.kind === 'error') note({ column, row, message: cell.message });
        const checked = checkTone(conditions?.[column] ?? [], cells);
        for (const error of checked.errors) note({ column, row, ...error });
        return tableCell(cell, column === 0, formats[column] ?? { kind: 'auto' }, locale, units?.[column], checked.tone);
      }),
    };
  });
  const status = rowsStatus(result.end, limit, hasUntil);
  if (!order) return { rows, status, errors };

  // Sort whole displayed rows only. Preserve source positions in diagnostics and on ties in either direction.
  const sorted = sortRows(rows, result, order);
  if (Array.isArray(sorted)) return { rows: sorted, status, errors };
  return { rows, status: [status, `⚠ sortBy, row ${sorted.row + 1}: ${sorted.message}`].filter(Boolean).join(' '), errors: [...errors, sorted] };
}
