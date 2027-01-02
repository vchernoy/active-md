import { formatNumber, type Format } from '@vchernoy/calc';
import { MISSING_TEXT, type NumberResult } from './number-results.js';
import type { Piece } from './pieces.js';

/** What a shown row has as its x: the text for the data table, and the message if `x=` failed there. */
export type RowX = { text: string; error?: string };

/** The x of every shown row: the result of `x=`, or the row's number without one. */
export function rowTexts(rows: readonly number[], results: readonly NumberResult[] | undefined, format: Format, locale: string | undefined): RowX[] {
  if (!results) return rows.map(row => ({ text: formatNumber(row, format, locale) }));
  return results.map(r => {
    if (r.kind === 'error') return { text: `⚠ ${r.message}`, error: r.message };
    return { text: r.kind === 'none' ? MISSING_TEXT : formatNumber(r.value, format, locale) };
  });
}

/**
 * The rows whose x labels are drawn: at most about 6, spread over the generated rows (`count`) so they don't
 * overlap at phone width. The first shown row is always labeled, and so is the last (it replaces the label
 * before it when the two would be too close).
 */
export function xTicks(rows: readonly number[], count: number): boolean[] {
  const picked = rows.map(() => false);
  if (!rows.length) return picked;
  const gap = Math.max(1, Math.ceil((count - 1) / 5));
  let last = 0;
  picked[0] = true;
  for (let i = 1; i < rows.length - 1; i++) if (rows[i]! - rows[last]! >= gap) { picked[i] = true; last = i; }
  const end = rows.length - 1;
  if (end > 0) {
    if (rows[end]! - rows[last]! < 0.75 * gap && last > 0) picked[last] = false;
    picked[end] = true;
  }
  return picked;
}

/** The labels under the plot: one slot per generated row, and the text of its x in those that `xTicks` picks. */
export function xLabels(rows: readonly number[], count: number, texts: readonly RowX[]): Piece[] {
  const slots: Piece[] = Array.from({ length: count }, () => ({ tag: 'span' }));
  xTicks(rows, count).forEach((labeled, i) => {
    const { text, error } = texts[i]!;
    if (labeled) slots[rows[i]!] = { tag: 'span', children: [{ tag: 'span', children: [error !== undefined ? '⚠' : text] }] };
  });
  return slots;
}
