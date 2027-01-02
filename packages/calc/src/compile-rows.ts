import type { ExpressionContext } from './compile-expression.js';
import { invalidExpression } from './compile-expression.js';
import { evaluateRows, type RowsResult } from './evaluate-rows.js';
import { possibleLength, type LengthRange } from './lengths.js';
import { missingIn, PRESENT } from './missing.js';
import { parseRowExpression } from './parser.js';
import { fieldList, sameShape } from './records.js';
import { refineType } from './shape-match.js';
import { holdsUnknown, type Type } from './shapes.js';
import type { Diagnostic, Program, Result, ScalarResult, Shape } from './types.js';

/** The expressions of a row generator (#365), as written in a document. */
export type RowsSpec = { until?: string; cells: readonly string[] }
  & ({ from: string; next: string; rows?: undefined } | { from?: string; rows: string; next?: undefined });
/** Which expression of a generator a problem is in: `from`, `next`, `rows`, `until`, or a cell by its index. */
export type RowsPart = 'from' | 'next' | 'rows' | 'until' | number;

export type CompiledRows<T extends ScalarResult = Result> = {
  /** Indices of string cells among the first displayColumns cells. Other cells must be numeric. */
  readonly stringColumns?: ReadonlySet<number>;
  /** Every document name the generator can read. */
  readonly deps: ReadonlySet<string>;
  /** Compile problems, at most one per expression, in the order from, next or rows, until, cells. */
  readonly problems: readonly { part: RowsPart; diagnostic: Diagnostic }[];
  /**
   * Generate up to `max` rows against the session's current results and evaluate the cells of the
   * rows `every` shows (every Nth, and always the last). One step budget covers the whole chain.
   * A problem in `from`, `next` or `until` ends it with that error; one in a cell is that cell's error.
   */
  evaluate(max: number, every?: number): RowsResult<T>;
  /**
   * The smallest and largest number of elements `rows` can have over every input in its declared range
   * (CALC-NESTED "Lengths", the part `rows=` needs), or undefined when there is no `rows`, it has a
   * problem, or the analysis can't bound it. Computed when asked.
   */
  rowsLength(): LengthRange | undefined;
};

/** The name bound to the current row inside a generator's expressions (#365). */
export const ROW = 'row';

type RowsProblem = { part: RowsPart; diagnostic: Diagnostic };
type RowExpression = ReturnType<typeof parseRowExpression>;
/** A generator's expressions, parsed. */
type RowParts = {
  from?: RowExpression | undefined;
  next?: RowExpression | undefined;
  /** The `rows` expression. */
  list?: RowExpression | undefined;
  until?: RowExpression | undefined;
  cells: readonly RowExpression[];
};

const rank = (part: RowsPart): number => (part === 'from' ? -3 : part === 'next' || part === 'rows' ? -2 : part === 'until' ? -1 : part);

/** Compile a row generator (#365). `displayColumns`: how many first cells may be strings. `missing`: how many may be missing, or all. */
export function compileRows({ program, prepared, limits, results }: ExpressionContext, spec: RowsSpec & { displayColumns?: number; missing?: true | number }): CompiledRows<ScalarResult> {
  const mayMiss = spec.missing === true ? spec.cells.length : spec.missing ?? 0;
  const displayColumns = spec.displayColumns ?? 0;
  const { parts, problems, deps, stringColumns } = parseParts(program, limits, spec, displayColumns);
  // A bad cell is local to that cell; it must not suppress checks of the chain or other cells.
  const missing = problems.some(p => typeof p.part === 'string') ? [] : missingProblems(program, spec, parts, mayMiss);
  problems.push(...missing);
  problems.sort((a, b) => rank(a.part) - rank(b.part));
  const chain = problems.find(p => typeof p.part === 'string');
  const { from, next, list, until } = parts;
  // A cell that can be missing where the host doesn't allow it has no value.
  const refused = new Map(missing.map(p => [p.part, p.diagnostic]));
  const cells = parts.cells.map((c, i) => {
    const diagnostic = refused.get(i);
    return (diagnostic ? undefined : c.expr) ?? invalidExpression(diagnostic ? [diagnostic] : c.diagnostics);
  });
  return {
    deps,
    ...(stringColumns.size ? { stringColumns } : {}),
    problems,
    rowsLength() {
      if (!list?.expr || spec.rows === undefined) return undefined;
      // Analyse the prepared graph, where constants are folded, even when the session runs the source graph (#275).
      const expr = program === prepared ? list.expr : parseRowExpression(prepared, spec.rows, { id: 'rows', limits, array: true }).expr;
      return expr && possibleLength(prepared, expr);
    },
    evaluate(max, every = 1) {
      const step = next?.expr ? { next: next.expr } : list?.expr ? { rows: list.expr } : undefined;
      if (chain || (from && !from.expr) || !step || (!from && !list) || (until && !until.expr)) {
        const d = chain?.diagnostic;
        return { count: 0, shown: [], cells: [], end: { kind: 'error', part: (chain?.part ?? (next || !list ? (from ? 'next' : 'from') : 'rows')) as 'from' | 'next' | 'rows' | 'until', row: 0, message: d?.message ?? (!from && !list ? 'a generator needs from and next, or rows' : 'invalid expression'), ...(d ? { span: d.span } : {}) } };
      }
      return evaluateRows({ name: ROW, displayColumns, ...(mayMiss ? { missing: mayMiss } : {}), ...(from?.expr ? { from: from.expr } : {}), ...step, ...(until?.expr ? { until: until.expr } : {}), cells },
        results.read, max, every, results.budget());
    },
  };
}

/** Parse each expression with what it may read, and note the first problem of each. */
function parseParts(program: Program, limits: ExpressionContext['limits'], spec: RowsSpec, displayColumns: number): { parts: RowParts; problems: RowsProblem[]; deps: Set<string>; stringColumns: Set<number> } {
  const problems: RowsProblem[] = [];
  const deps = new Set<string>();
  const parse = (part: RowsPart, text: string, options: NonNullable<Parameters<typeof parseRowExpression>[2]>): RowExpression => {
    const c = parseRowExpression(program, text, { id: typeof part === 'string' ? part : 'value', limits, ...options });
    for (const d of c.deps) deps.add(d);
    if (c.diagnostics[0]) problems.push({ part, diagnostic: c.diagnostics[0] });
    return c;
  };
  const unbound = (what: string) => ({ name: ROW, message: `"${ROW}" is the current row; ${what}, so it can't read ${ROW}` });
  const from = spec.from === undefined ? undefined : parse('from', spec.from, { record: true, unbound: unbound('from gives the first row') });
  const list = spec.rows === undefined ? undefined : parse('rows', spec.rows, { array: true, unbound: unbound('rows gives the rows') });
  // The current row's type: from's, or (rows= without from) the element type of rows.
  const scope = { name: ROW, type: from && from.type !== 'unknown' ? from.type : list ? list.type : 'unknown' };
  const next = spec.next === undefined ? undefined : parse('next', spec.next, { record: true, scope });
  const mismatch = rowTypeProblem(from, next, list);
  if (mismatch) problems.push(mismatch);
  const until = spec.until === undefined ? undefined : parse('until', spec.until, { scope });
  const cells = spec.cells.map((text, i) => parse(i, text, { scope, display: i < displayColumns }));
  const stringColumns = new Set(cells.flatMap((c, i) => c.string ? [i] : []));
  return { parts: { from, next, list, until, cells }, problems, deps, stringColumns };
}

/** `next` gives the row after `row`, and every element of `rows` is a row after `from`, so each must be the same type as `from`. */
function rowTypeProblem(from: RowExpression | undefined, next: RowExpression | undefined, list: RowExpression | undefined): RowsProblem | undefined {
  const after = next ?? list;
  if (!after?.expr || !from?.expr || from.type === 'unknown' || after.type === 'unknown') return undefined;
  const [part, what, gives] = next ? ['next' as const, 'next must give', 'it gives'] : ['rows' as const, 'every element of rows must be', 'its elements are'];
  const message = typeof from.type === 'string'
    ? typeof after.type === 'string' ? undefined : `${what} a number, like from; ${gives} records { ${fieldList(after.type)} }`.replace('it gives records', 'it gives a record')
    : typeof after.type === 'string' ? `${what} a record { ${fieldList(from.type)} }, like from; ${gives} ${next ? 'a number' : 'numbers'}`
    : (why => why && `${what} a record with the same fields as from: { ${fieldList(from.type as Shape)} } and { ${fieldList(after.type as Shape)} }; ${why}`)(sameShape(from.type, after.type));
  return message ? { part, diagnostic: { severity: 'error', message, span: after.expr.span } } : undefined;
}

/** The type of the rows if an error elsewhere leaves it or a part of it unknown, as far as `from` and `next` tell. */
function openType(from: Type | undefined, next: Type): Type | undefined {
  if (from === undefined || from === 'unknown') return next === 'unknown' || from === 'unknown' ? next : undefined;
  if (next === 'unknown') return from;
  return holdsUnknown(from) || holdsUnknown(next) ? refineType(from, next) : undefined;
}

/**
 * Where a row can hold a missing number (#547). Rows can; the stop condition and, unless the host shows
 * missing numbers (the first `mayMiss` cells), each cell can't.
 */
function missingProblems(program: Program, spec: RowsSpec, { from, next, list, until, cells }: RowParts, mayMiss: number): RowsProblem[] {
  const analysis = missingIn(program, spec.from, spec.next, spec.rows, spec.until, ...spec.cells);
  if (!analysis) return [];
  const problems: RowsProblem[] = [];
  const note = (part: RowsPart, found: readonly Diagnostic[]) => { if (found[0]) problems.push({ part, diagnostic: found[0] }); };
  let row = PRESENT;
  if (from?.expr) { const r = analysis.expression(from.expr); row = r.value; note('from', r.diagnostics); }
  if (list?.expr) { const r = analysis.rows(row, list.expr); row = r.value; note('rows', r.diagnostics); }
  if (next?.expr) { const r = analysis.steady(row, next.expr, ROW, openType(from?.type, next.type)); row = r.value; note('next', r.diagnostics); }
  const scope = { name: ROW, value: row };
  if (until?.expr) note('until', analysis.expression(until.expr, { scope, need: 'a condition needs a number' }).diagnostics);
  cells.forEach((c, i) => {
    if (c.expr) note(i, analysis.expression(c.expr, { scope, ...(i < mayMiss ? {} : { need: 'a value is needed here' }) }).diagnostics);
  });
  return problems;
}
