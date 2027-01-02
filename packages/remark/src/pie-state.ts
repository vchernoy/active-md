import { itemValues } from './chart-values.js';
import type { NumberResult } from './number-results.js';

/** What a pie draws. `missing`: which slices have no number, when any has none. Their value is 0. */
export type PieState =
  | { kind: 'ok'; values: number[]; shares: number[]; missing?: boolean[] }
  | { kind: 'empty'; missing?: boolean[] }
  | { kind: 'error'; index: number; message: string };

/** Values are weights: each slice's share is value / total. Negative values are errors; an all-zero total is empty. A missing
 * number (#547) has no share: the other slices make up the whole. */
export function pieState(results: readonly NumberResult[], shown?: readonly boolean[]): PieState {
  const read = itemValues(results, i => !shown || shown[i] === true, 'slice', value => (value < 0 ? `a slice value can't be negative (got ${value})` : undefined));
  if ('message' in read) return { kind: 'error', ...read };
  const { values } = read;
  const missing = read.missing.includes(true) ? { missing: read.missing } : {};
  // Scale by the largest weight before summing, so finite weights near the numeric limit can't overflow.
  const max = Math.max(0, ...values);
  if (max === 0) return { kind: 'empty', ...missing };
  const scaled = values.map(v => v / max);
  const total = scaled.reduce((a, b) => a + b, 0);
  return { kind: 'ok', values, shares: scaled.map(v => v / total), ...missing };
}
