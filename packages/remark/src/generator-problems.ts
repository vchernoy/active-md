import type { CompiledRows, Diagnostic, RowsEnd, ScalarResult } from '@vchernoy/calc';
import { MAX_ROWS, type Generator } from './generated-rows.js';

/** What is wrong with from, next, rows or until before any row is made. */
export function chainProblem(rows: Pick<CompiledRows<ScalarResult>, 'problems'>): string | undefined {
  const problem = rows.problems.find(({ part }) => typeof part === 'string');
  return problem && `${problem.part}: ${problem.diagnostic.message}`;
}

type Problem = Pick<Diagnostic, 'message' | 'severity'>;

/** What stopped the rows: an error in from, next, rows or until, or that until was not reached within limit. */
export function endProblem(end: RowsEnd, { until, limit }: Pick<Generator, 'until' | 'limit'>): Problem | undefined {
  if (end.kind === 'error') return { message: `${end.part}${end.part === 'from' ? '' : ` (row ${end.row + 1})`}: ${end.message}`, severity: 'error' };
  if (end.kind === 'max' && until !== undefined) return { message: `until was not reached within limit=${limit} rows; the rows stop there`, severity: 'warning' };
  return undefined;
}

/**
 * What the length analysis (CALC-NESTED "Lengths") proves about rows=: it is always empty, or, without until=, it can have
 * more rows than limit= shows (the rest are cut with no note). `length`: undefined without rows=, or when nothing is known.
 */
export function lengthProblem(length: { max: number } | undefined, { from, until, limit }: Generator): Problem | undefined {
  if (!length) return undefined;
  if (length.max === 0) return { message: `rows is always an empty array, so ${from !== undefined ? 'only the from row is shown' : 'nothing is shown'}`, severity: 'warning' };
  const most = length.max + (from !== undefined ? 1 : 0);
  if (until !== undefined || most <= limit) return undefined;
  const fix = most <= MAX_ROWS ? `raise limit to ${most}, or add until=` : `limit can be at most ${MAX_ROWS}: shorten rows, or add until=`;
  return { message: `rows can have up to ${length.max} elements${from !== undefined ? ' after from' : ''}, more than limit=${limit} shows; the rows past the limit are cut without a note (${fix})`, severity: 'warning' };
}
