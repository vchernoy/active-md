import type { RowsEnd, RowsSpec } from '@vchernoy/calc';

/** The largest `limit`: rows one generator may make. */
export const MAX_ROWS = 200;
/** The attributes that make a container generate its rows. */
export const GENERATOR_KEYS: readonly string[] = ['from', 'next', 'rows', 'until', 'limit', 'every'];

/** A generator's expressions as written: `from` and `next`, or `rows` (#517) after an optional `from`. */
export type RowsSource = { from: string; next: string; rows?: undefined } | { from?: string; rows: string; next?: undefined };

/** A generated control's attributes, checked (#365, #517). */
export type Generator = RowsSource & { until?: string; limit: number; every: number };

/** The source part of a calc `RowsSpec`, without undefined keys. */
export function rowsSource(g: RowsSource): RowsSource {
  return g.rows !== undefined ? { ...(g.from !== undefined ? { from: g.from } : {}), rows: g.rows } : { from: g.from, next: g.next };
}

/** The calc spec of a generator with these cells. */
export function rowsSpec(g: Generator, cells: readonly string[]): RowsSpec {
  return { ...rowsSource(g), ...(g.until !== undefined ? { until: g.until } : {}), cells };
}

/** The most rows `every` can show out of `limit`: rows 0, every, 2·every, …, plus the last. A constant, for budgets. */
export function rowCapacity(limit: number, every: number): number {
  return Math.min(limit, Math.ceil(limit / every) + 1);
}

/** The text under a generated control: an error that stopped the rows, or that `until` was never reached. Empty when neither. */
export function rowsStatus(end: RowsEnd, limit: number, hasUntil: boolean): string {
  if (end.kind === 'error') return `⚠ ${end.part}${end.part === 'from' ? '' : `, row ${end.row + 1}`}: ${end.message}`;
  if (end.kind === 'max' && hasUntil) return `Stopped at limit=${limit} rows; until was not reached.`;
  return '';
}
