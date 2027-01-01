/** Turns the values of a host into values of the evaluator, and back. */
import type { Budget } from './budget.js';
import { force } from './evaluate-records.js';
import { EvalError, failure } from './evaluation-error.js';
import type { Evaluation } from './evaluation.js';
import { MAX_HOST_ITEMS, MAX_STRING_RESULT_BYTES, utf8Bytes, type Expr, type HostArray, type HostRecord, type ResultArray, type ResultRecord } from './types.js';
import { isArray, isNone, type Cell, type Value } from './values.js';

type HostValue = number | string | HostRecord | HostArray;
type HostResult = number | string | null | ResultRecord | ResultArray;

/**
 * Rehydrate a checked input for evaluation. Numeric buffers can be shared directly.
 * Input records have already been evaluated so their cells contain concrete values.
 */
export function fromInput(v: HostValue, expr: Expr, budget: Budget): Value {
  if (typeof v !== 'object') return v;
  if (Array.isArray(v) && (!v.length || typeof v[0] === 'number')) return { items: v };
  budget.enter();
  try {
    if (Array.isArray(v)) {
      budget.step(v.length);
      return { items: v.map(item => fromInput(item, expr, budget)) };
    }
    const cells = new Map<string, Cell>();
    for (const [field, item] of Object.entries(v)) {
      budget.step();
      cells.set(field, { expr, frame: undefined, value: fromInput(item, expr, budget) });
    }
    return { names: () => [...cells.keys()], cell: field => cells.get(field) };
  } finally { budget.leave(); }
}

/** How much of a result is written so far. `present`: a missing number is an error, as in what an action writes to inputs. */
export type Written = { n: number; bytes: number; present?: true };

/** Charges for `text` in a result that holds `used` bytes of text already, and gives its own. Each appearance counts, including repeated references to the same immutable string. */
export function accountText(text: string, expr: Expr, budget: Budget, used: number): number {
  const bytes = utf8Bytes(text);
  budget.step(bytes);
  if (used + bytes > MAX_STRING_RESULT_BYTES) throw failure(`the result has too much text (limit ${MAX_STRING_RESULT_BYTES} UTF-8 bytes)`, expr.span);
  return bytes;
}

/** Another node of a result: a scalar, an array, a record or a field. */
function write(count: Written, expr: Expr, budget: Budget): void {
  if (++count.n > MAX_HOST_ITEMS) throw failure(`the array is too large to show: more than ${MAX_HOST_ITEMS} numbers, records and fields`, expr.span);
  budget.step();
}

/**
 * A value as a host sees it (#507): a scalar, a frozen plain object of a record's fields in
 * written order, every field evaluated, or a frozen array (a record field or an array element that holds one, milestones
 * 4b, 4c). Each node written (a scalar, an array, a record, a field) costs a step
 * and counts toward MAX_HOST_ITEMS; a shared part is written, and counted, each time it occurs. An
 * error in a field is the result, naming where it is (`rows[3].bal: …`). A missing number (#547) is null, or
 * with `count.present` an error.
 */
export function hostValue(v: Value, place: string, expr: Expr, cx: Evaluation, count: Written): HostResult {
  const { budget } = cx;
  write(count, expr, budget);
  if (typeof v === 'number') return v;
  if (isNone(v)) {
    if (count.present) throw failure(`${place} is missing, and an input needs a value`, expr.span);
    return null;
  }
  if (typeof v === 'string') {
    count.bytes += accountText(v, expr, budget, count.bytes);
    return v;
  }
  budget.enter();
  try {
    // An array in a record field (CALC-NESTED milestone 4b): a frozen array, each element a node of its own.
    if (isArray(v)) return Object.freeze(v.items.map((x, i) => hostValue(x, `${place}[${i}]`, expr, cx, count))) as ResultArray;
    const out = {};
    for (const field of v.names()) {
      write(count, expr, budget);
      let value: Value;
      try { value = force(v.cell(field)!, cx); }
      catch (e) {
        if (!(e instanceof EvalError)) throw e;
        throw new EvalError({ ...e.result, message: `${place}.${field}: ${e.result.message}` }, e.inFunction);
      }
      // defineProperty, so a field named like an Object.prototype member stays an own field.
      Object.defineProperty(out, field, { value: hostValue(value, `${place}.${field}`, expr, cx, count), enumerable: true });
    }
    return Object.freeze(out) as ResultRecord;
  } finally { budget.leave(); }
}
