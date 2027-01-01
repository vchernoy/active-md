import type { ScalarResult } from '@vchernoy/calc';

/** The conditions over `row` that color a column's cells: `good` and `bad` on `::col` (#605), as on `:value` (#170). */
export type CellTone = { good?: string; bad?: string };
export type Tone = 'good' | 'bad';
/** In the order of the cells, and of precedence. */
const TONES = ['bad', 'good'] as const;

/** The tone conditions of a table's columns as cell expressions, which follow the column values: per column, bad and then good. */
export function toneCells(tones: readonly (CellTone | undefined)[]): string[] {
  return tones.flatMap(tone => TONES.flatMap(key => tone?.[key] ?? []));
}

/** One condition of a column: the tone it gives, and which of a row's cells is its result. */
export type ToneCondition = { tone: Tone; at: number };

/** The conditions of each column, when the results of `toneCells` follow one cell for each column. */
export function toneConditions(tones: readonly (CellTone | undefined)[]): ToneCondition[][] {
  let next = tones.length;
  return tones.map(tone => TONES.flatMap(key => (tone?.[key] !== undefined ? [{ tone: key, at: next++ }] : [])));
}

/** A cell's tone from its column's conditions: bad wins over good, and an error or a missing number in either gives none. */
export function checkTone(conditions: readonly ToneCondition[], cells: readonly ScalarResult[]): { tone?: Tone; errors: { message: string; tone: Tone }[] } {
  const checked = conditions.map(({ tone, at }) => ({ tone, result: cells[at]! }));
  const errors = checked.flatMap(({ tone, result }) => (result.kind === 'error' ? [{ message: result.message, tone }] : []));
  if (checked.some(({ result }) => result.kind !== 'value')) return { errors };
  const met = checked.find(({ result }) => result.kind === 'value' && result.value !== 0);
  return met ? { tone: met.tone, errors } : { errors };
}
