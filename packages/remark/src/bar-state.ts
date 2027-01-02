import { itemValues } from './chart-values.js';
import type { NumberResult } from './number-results.js';

/** What plain bars draw. `missing`: which bars have no number, when any has none. Their value is 0. */
export type BarState =
  | { kind: 'ok'; values: number[]; missing?: boolean[] }
  | { kind: 'error'; index: number; message: string };

/** Every bar needs a finite number; negative values are allowed (they extend left of zero). A missing one (#547) has no bar. */
export function barState(results: readonly NumberResult[], shown?: readonly boolean[]): BarState {
  const read = itemValues(results, i => !shown || shown[i] === true, 'bar');
  if ('message' in read) return { kind: 'error', ...read };
  const { values, missing } = read;
  return { kind: 'ok', values, ...(missing.includes(true) ? { missing } : {}) };
}
