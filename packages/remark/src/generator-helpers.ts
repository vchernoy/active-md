import { ROW, type CompiledRows, type Program, type RowsResult, type RowsSpec, type ScalarResult } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { ContainerDirective } from 'mdast-util-directive';
import type { ConstantControlValueFn, DirectiveBaseContext } from './directive-context.js';
import { MAX_ROWS, rowsSource, type Generator, type RowsSource } from './generated-rows.js';
import type { Piece } from './pieces.js';

/** Generated table/bar/line helpers use the same document state and diagnostic callbacks (#775). */
export type GeneratorHelperContext = DirectiveBaseContext & {
  program: Pick<Program, 'names'>;
  constantControlValue: ConstantControlValueFn;
};

export function createGeneratorHelpers(ctx: GeneratorHelperContext) {
  const { program, constantControlValue, isVisible, report, at } = ctx;
  /** A neutral element from the shared generator code, as hast. */
  function toHast(piece: Piece | string): ElementContent {
    if (typeof piece === 'string') return { type: 'text', value: piece };
    return { type: 'element', tagName: piece.tag, properties: { ...(piece.props ?? {}) }, children: (piece.children ?? []).map(toHast) };
  }

  /**
   * The generator attributes (#365) of a :::table, :::bars or :::line: from= and next= (live), or rows= (live,
   * an array, #517; tables and charts alike) after an optional from=, until= (live, optional), limit= (a constant
   * whole number from 1 to MAX_ROWS) and every= (a constant from 1 to limit, default 1). A string is the problem.
   */
  function generatorOf(attrs: Record<string, string | null | undefined>, what: string): Generator | string {
    const from = attrs.from?.trim(), next = attrs.next?.trim(), rows = attrs.rows?.trim();
    if (attrs.rows !== undefined) {
      if (!rows) return 'rows needs a calc expression that gives an array of rows, e.g. rows=years';
      if (attrs.next !== undefined) return `a generated ${what} takes next= or rows=, not both: rows= already lists the rows after from=`;
      if (attrs.from !== undefined && !from) return 'from needs a calc expression, the row before the rows, e.g. from=start';
    } else if (!from || !next) return `a generated ${what} needs from= (the first row) and next= (the row after row), e.g. from=start next="step(row)", or rows= (an array of rows, e.g. rows=years)`;
    if (attrs.until !== undefined && !attrs.until?.trim()) return 'until needs a calc expression over row, e.g. until="row.year >= years"';
    if (attrs.limit === undefined) return `a generated ${what} needs limit=, the most rows it may make (a whole number from 1 to ${MAX_ROWS})`;
    const limit = constantControlValue((attrs.limit ?? '').trim(), 'limit');
    if (typeof limit === 'string') return limit;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ROWS) return `limit must be a whole number from 1 to ${MAX_ROWS}`;
    let every = 1;
    if (attrs.every !== undefined) {
      const parsed = constantControlValue((attrs.every ?? '').trim(), 'every');
      if (typeof parsed === 'string') return parsed;
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > limit) return 'every must be a whole number from 1 to limit';
      every = parsed;
    }
    const source: RowsSource = rows !== undefined ? { ...(from ? { from } : {}), rows } : { from: from!, next: next! };
    return { ...source, ...(attrs.until !== undefined ? { until: attrs.until!.trim() } : {}), limit, every };
  }

  /** The calc spec of a generator with these cells. */
  function rowsSpec(g: Generator, cells: readonly string[]): RowsSpec {
    return { ...rowsSource(g), ...(g.until !== undefined ? { until: g.until } : {}), cells };
  }

  /** The row attributes the runtime reads, as hast properties. */
  function rowProperties(g: Generator): Record<string, string> {
    return {
      ...(g.from !== undefined ? { dataActiveRowFrom: g.from } : {}), ...(g.next !== undefined ? { dataActiveRowNext: g.next } : {}), ...(g.rows !== undefined ? { dataActiveRowRows: g.rows } : {}),
      ...(g.until !== undefined ? { dataActiveRowUntil: g.until } : {}), dataActiveRowLimit: String(g.limit), ...(g.every !== 1 ? { dataActiveRowEvery: String(g.every) } : {}),
    };
  }

  /** A generator problem in from, next or until, as text for the control. */
  function chainProblem(rows: CompiledRows<ScalarResult>): string | undefined {
    const p = rows.problems.find(problem => typeof problem.part === 'string');
    return p && `${p.part}: ${p.diagnostic.message}`;
  }

  /** A document name `row` is hidden inside a generator, where row is the current row: say so once per control. */
  function warnRowShadow(node: ContainerDirective, what: string): void {
    if (program.names.has(ROW) && isVisible(node)) report({ message: `the document defines "${ROW}", but inside this ${what}'s next, until and values ${ROW} is the current row (from still reads the document's ${ROW}); rename the document's ${ROW} to use it there`, severity: 'warning' }, at(node));
  }

  /** The rows that a generated block shows now, undefined in a hidden one. `name`: how messages call the block, which say what stopped the rows or what is cut. */
  function showRows<T extends ScalarResult>(node: ContainerDirective, name: string, rows: CompiledRows<T>, g: Generator): RowsResult<T> | undefined {
    if (!isVisible(node)) return undefined;
    const result = rows.evaluate(g.limit, g.every);
    reportRows(node, name, result, g);
    reportRowsLength(node, name, rows, g);
    return result;
  }

  /** Reports a generated control's stop reason at render: an error in from/next/until, or until not reached within limit (a warning). */
  function reportRows(node: ContainerDirective, label: string, result: RowsResult<ScalarResult>, { until, limit }: Generator): void {
    const end = result.end;
    if (end.kind === 'error') report({ message: `${label}: ${end.part}${end.part === 'from' ? '' : ` (row ${end.row + 1})`}: ${end.message}`, severity: 'error' }, at(node));
    else if (end.kind === 'max' && until !== undefined) report({ message: `${label}: until was not reached within limit=${limit} rows; the rows stop there`, severity: 'warning' }, at(node));
  }

  /**
   * What the length analysis (CALC-NESTED "Lengths") proves about a rows= generator, as render warnings: rows= is
   * always empty, or, without until=, it can have more rows than limit= shows (the rest are cut with no note).
   */
  function reportRowsLength(node: ContainerDirective, label: string, rows: CompiledRows<ScalarResult>, g: Generator): void {
    if (g.rows === undefined) return;
    const length = rows.rowsLength();
    if (!length) return;
    const prefix = g.from !== undefined ? 1 : 0;
    if (length.max === 0) {
      report({ message: `${label}: rows is always an empty array, so ${prefix ? 'only the from row is shown' : 'nothing is shown'}`, severity: 'warning' }, at(node));
      return;
    }
    const most = length.max + prefix;
    if (g.until !== undefined || most <= g.limit) return;
    const fix = most <= MAX_ROWS ? `raise limit to ${most}, or add until=` : `limit can be at most ${MAX_ROWS}: shorten rows, or add until=`;
    report({ message: `${label}: rows can have up to ${length.max} elements${prefix ? ' after from' : ''}, more than limit=${g.limit} shows; the rows past the limit are cut without a note (${fix})`, severity: 'warning' }, at(node));
  }

  return { toHast, generatorOf, rowsSpec, rowProperties, chainProblem, warnRowShadow, showRows };
}
