import type { NoneResult, Result } from '@vchernoy/calc';

/** A number a view shows: a value, an error or a missing number (#547). */
export type NumberResult = Result | NoneResult;
/** What every view shows for a missing number (#547), without its format, units or tone. */
export const MISSING_TEXT = '—';
