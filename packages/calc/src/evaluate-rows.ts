/** Generated rows (#365): from / next / until, evaluated as one chain within one budget. */
import { Budget } from './budget.js';
import { force } from './evaluate-records.js';
import { calcError, EvalError, failure } from './evaluation-error.js';
import { Evaluation, type Lookup } from './evaluation.js';
import type { Frame } from './frames.js';
import { accountText } from './host-values.js';
import { DEFAULT_LIMITS, type Expr, type Result, type ScalarResult, type Span } from './types.js';
import { isArray, isNone, num, type RecordValue, type Value } from './values.js';

/** A row generator's prepared expressions. `missing`: how many of the first cells may give a missing number (#547); in any other cell it is an error. `cells` are scalar expressions read for each shown row, or the error of one that didn't compile. */
export type RowsProgram = { name: string; displayColumns?: number; missing?: number; from?: Expr; until?: Expr; cells: readonly (Expr | Extract<Result, { kind: 'error' }>)[] }
  & ({ next: Expr; rows?: undefined } | { rows: Expr; next?: undefined });

/**
 * Why generation stopped: `until` held for the last row, the row cap was reached, `rows` ran out
 * (#517), or `from`, `next`, `rows` or `until` failed at row `row` (0-based).
 */
export type RowsEnd =
  | { kind: 'until' }
  | { kind: 'max' }
  | { kind: 'done' }
  | { kind: 'error'; part: 'from' | 'next' | 'rows' | 'until'; row: number; message: string; span?: Span };

/** `count`: rows generated; `shown`: the indexes of the rows shown, each with one result per cell in `cells`. */
export type RowsResult<T extends ScalarResult = Result> = { count: number; shown: number[]; cells: T[][]; end: RowsEnd };

/** The rows shown with `every`: rows 0, every, 2·every, …, and always the last one. */
export function pickRows(count: number, every = 1): number[] {
  const step = Number.isInteger(every) && every >= 1 ? every : 1;
  const out: number[] = [];
  for (let i = 0; i < count; i += step) out.push(i);
  if (count > 0 && out[out.length - 1] !== count - 1) out.push(count - 1);
  return out;
}

/**
 * Generate rows: `from` is row 0; while `until` is false (or absent) and fewer than `max` rows
 * exist, `next` (with the name bound to the current row) gives the next row. The row for which
 * `until` holds is the last one. With `rows` (#517) instead of `next`, the rows are `from` (when
 * given) and then the elements of that array, in order, under the same `until` and `max`; when
 * they run out first, generation ends there (`done`). Then each shown row's cells are evaluated
 * with the name bound to it. Every step, of every row and cell, is charged to `budget`. Never
 * throws for calc errors.
 */
export function evaluateRows(p: RowsProgram, lookup: Lookup, max: number, every = 1, budget = new Budget(DEFAULT_LIMITS.maxSteps)): RowsResult<ScalarResult> {
  const chain = new RowChain(p, new Evaluation(lookup, budget));
  const { rows, end } = generateRows(p, max, chain);
  const shown = pickRows(rows.length, every);
  return { count: rows.length, shown, cells: evaluateCells(p, shown.map(i => rows[i]!), chain), end };
}

/** What the expressions of one generator share: the row they are about, and how their errors are told. */
class RowChain {
  private readonly depth: number;
  private readonly defs: ReadonlyMap<string, Expr>;
  constructor(private readonly p: RowsProgram, readonly cx: Evaluation) {
    this.depth = cx.budget.nesting();
    this.defs = new Map([[p.name, { kind: 'num', value: 0, span: (p.from ?? p.rows ?? p.next)!.span }]]);
  }
  /** The names that an expression about `row` sees. */
  frame(row: Value): Frame { return { defs: this.defs, values: new Map([[this.p.name, row]]) }; }
  /** The result that an exception stands for. */
  error(e: unknown): Extract<Result, { kind: 'error' }> { return calcError(e, this.cx.budget, this.depth).result; }
  /** The end of generation at row `row`, where `part` failed. */
  failed(part: 'from' | 'next' | 'rows' | 'until', row: number, e: unknown): RowsEnd {
    const { message, span } = this.error(e);
    return { kind: 'error', part, row, message, ...(span ? { span } : {}) };
  }
  /** The end of generation after row `i`, when `until` holds for it or fails. */
  ends(i: number, row: Value, frame?: Frame): RowsEnd | undefined {
    const { until } = this.p;
    if (!until) return undefined;
    try { return num(this.cx.evaluate(until, frame ?? this.frame(row)), until) !== 0 ? { kind: 'until' } : undefined; }
    catch (e) { return this.failed('until', i, e); }
  }
}

type Generated = { rows: Value[]; end: RowsEnd };

function generateRows(p: RowsProgram, max: number, chain: RowChain): Generated {
  let first: Value | undefined;
  if (p.from) {
    try { finishRow(first = chain.cx.evaluate(p.from), chain.cx); }
    catch (e) { return { rows: [], end: chain.failed('from', 0, e) }; }
  }
  if (p.rows) return listedRows(p.rows, first, Math.max(0, Math.floor(max)), chain);
  return first === undefined ? { rows: [], end: { kind: 'max' } } : chainedRows(p.next!, first, max, chain);
}

/** Rows that `next` makes, each from the one before. */
function chainedRows(next: Expr, first: Value, max: number, chain: RowChain): Generated {
  const rows: Value[] = [], records = !isScalarRow(first), limit = Math.max(0, Math.floor(max));
  let row = first;
  for (let i = 0; i < limit; i++) {
    rows.push(row);
    const frame = chain.frame(row);
    const end = chain.ends(i, row, frame);
    if (end) return { rows, end };
    if (i === max - 1) break;
    try {
      row = chain.cx.evaluate(next, frame);
      checkKind(row, records, 'next must give', next);
      finishRow(row, chain.cx);
    } catch (e) { return { rows, end: chain.failed('next', i, e) }; }
  }
  return { rows, end: { kind: 'max' } };
}

/** `first`, when there is one, and then the elements of `list`. The array is computed once, in full; only its display is cut. */
function listedRows(list: Expr, first: Value | undefined, limit: number, chain: RowChain): Generated {
  const rows: Value[] = [], before = first === undefined ? 0 : 1;
  let source: readonly Value[];
  try {
    const array = chain.cx.evaluate(list);
    if (!isArray(array)) throw failure('rows must give an array', list.span);
    source = array.items;
  } catch (e) {
    // As with next=, the rows stop where they fail: from (when given, and shown by limit) is still row 0.
    const end = chain.failed('rows', before, e);
    if (first === undefined || !(limit > 0)) return { rows, end };
    // from was the last row anyway when until holds for it, or when the limit is 1.
    return { rows: [first], end: chain.ends(0, first) ?? (limit === 1 ? { kind: 'max' } : end) };
  }
  const records = !isScalarRow(first ?? source[0]!);
  for (let i = 0; i < limit; i++) {
    const row = i < before ? first! : source[i - before];
    if (row === undefined) return { rows, end: { kind: 'done' } };
    if (i >= before) {
      try {
        checkKind(row, records, 'every element of rows must be', list);
        finishRow(row, chain.cx);
      } catch (e) { return { rows, end: chain.failed('rows', i, e) }; }
    }
    rows.push(row);
    const end = chain.ends(i, row);
    if (end) return { rows, end };
  }
  return { rows, end: { kind: 'max' } };
}

/** Whether a row is a number, missing or not (#547), rather than a record. */
const isScalarRow = (v: Value): boolean => typeof v === 'number' || isNone(v);

/** The type checker makes every row the same type as the first; this is defence in depth. */
function checkKind(row: Value, records: boolean, what: string, at: Expr): void {
  if (isScalarRow(row) === records) throw failure(`${what} ${records ? 'a record' : 'a number'}, like from`, at.span);
}

/**
 * Finish a row: read every field once, so the next row reads finished values and the chain never
 * nests deeper than one row. A field that fails keeps its error (a cell or the stop condition that
 * reads it shows it); the row itself still exists.
 */
function finishRow(row: Value, cx: Evaluation): void {
  // Scalars and arrays are already finished.
  if (typeof row === 'object' && !isArray(row)) finishRecord(row, cx, new Set());
}

/**
 * A record can be shared by many fields (a function may build {x: a, y: a} many levels deep): finish
 * each record once, and charge every field read, so the work is bounded by the step budget (#378 review).
 */
function finishRecord(record: RecordValue, cx: Evaluation, done: Set<RecordValue>): void {
  if (done.has(record)) return;
  done.add(record);
  cx.budget.enter();
  try {
    for (const name of record.names()) {
      const cell = record.cell(name);
      if (!cell) continue;
      cx.budget.step();
      try {
        const value = force(cell, cx);
        if (typeof value === 'object' && !isArray(value)) finishRecord(value, cx, done);
      } catch (e) {
        if (!(e instanceof EvalError)) throw e;
        cell.failed ??= e;
      }
    }
  } finally { cx.budget.leave(); }
}

/** The cells of the rows shown, one result for each. */
function evaluateCells(p: RowsProgram, rows: readonly Value[], chain: RowChain): ScalarResult[][] {
  let bytes = 0;
  return rows.map(row => {
    const frame = chain.frame(row);
    return p.cells.map((cell, i): ScalarResult => {
      if (cell.kind === 'error') return cell;
      try {
        const value = chain.cx.evaluate(cell, frame);
        if (typeof value === 'string' && i < (p.displayColumns ?? 0)) {
          bytes += accountText(value, cell, chain.cx.budget, bytes);
          return { kind: 'string', value };
        }
        if (isNone(value) && i < (p.missing ?? 0)) return { kind: 'none' };
        return { kind: 'value', value: num(value, cell) };
      } catch (e) { return chain.error(e); }
    });
  });
}
