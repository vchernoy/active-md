import type { CompiledRows, ScalarResult } from '@vchernoy/calc';
import { toneCells, toneConditions, type Tone } from './cell-tone.js';
import type { ChartProblem } from './chart-items.js';
import type { GeneratedTable } from './generated-table.js';
import type { Column } from './table-columns.js';

type Rows = Pick<CompiledRows<ScalarResult>, 'problems' | 'stringColumns'>;

/**
 * What each row is computed from: the value of every column, then the tone conditions and last the sort key, which the page
 * doesn't show. So they have the same row, dependencies and limits as the values. A column shows a missing number (#547); a
 * condition and the key decide something, so they refuse one.
 */
export function tableCells(columns: readonly Column[], sortBy: string | undefined): { cells: string[]; displayColumns: number; missing: number } {
  const cells = [...columns.map(c => c.expression), ...toneCells(columns.map(c => c.tone)), ...(sortBy !== undefined ? [sortBy] : [])];
  return { cells, displayColumns: columns.length, missing: columns.length };
}

/** What an expression of the table is for: a column's value, one of its tone conditions or, without a column, the sort key. */
type Part = { column?: Column; tone?: Tone };

const nameOf = ({ column, tone }: Part): string => (column ? `column "${column.header}"${tone ? ` ${tone}` : ''}` : 'sortBy');

const problemOf = (part: Part, message: string, row?: number): ChartProblem =>
  ({ problem: `${nameOf(part)}${row === undefined ? '' : ` (row ${row + 1})`}: ${message}`, ...(part.column ? { where: part.column.node } : {}) });

/** The problems of the expressions, in the order of `tableCells`. */
function cellProblems({ problems }: Rows, columns: readonly Column[]): { part: Part; message: string }[] {
  const tones = toneConditions(columns.map(c => c.tone)).flatMap((conditions, i) => conditions.map(({ tone, at }) => ({ at, part: { column: columns[i]!, tone } })));
  return problems.flatMap(({ part, diagnostic: { message } }) => {
    if (typeof part !== 'number') return [];
    const column = columns[part];
    return [{ part: column ? { column } : tones.find(({ at }) => at === part)?.part ?? {}, message }];
  });
}

/** Why there can't be a table, if anything: a value or the sort key that doesn't compile, or a string in a column for numbers. */
export function columnProblem(rows: Rows, columns: readonly Column[]): ChartProblem | undefined {
  const first = cellProblems(rows, columns).find(({ part }) => !part.tone);
  if (first) return problemOf(first.part, first.message);
  for (const index of rows.stringColumns ?? []) {
    const column = columns[index]!, { spec, units } = column;
    const numeric = spec !== undefined ? 'format' : units?.prefix !== undefined ? 'prefix' : units?.suffix !== undefined ? 'suffix' : undefined;
    if (numeric) return problemOf({ column }, `${numeric} requires a number`);
  }
  return undefined;
}

/**
 * What is wrong in the table as it is shown now. A condition that doesn't compile leaves its column without a tone, as on
 * :value; it is reported once, and not at a row.
 */
export function shownProblems(rows: Rows, columns: readonly Column[], errors: GeneratedTable['errors']): ChartProblem[] {
  const broken = cellProblems(rows, columns).filter(({ part }) => part.tone);
  const isBroken = (column: Column | undefined, tone: Tone | undefined) => broken.some(({ part }) => part.column === column && part.tone === tone);
  return [
    ...broken.map(({ part, message }) => problemOf(part, message)),
    ...errors.flatMap(({ column: index, tone, row, message }) => {
      const column = columns[index];
      return isBroken(column, tone) ? [] : [problemOf({ ...(column ? { column } : {}), ...(tone ? { tone } : {}) }, message, row)];
    }),
  ];
}
