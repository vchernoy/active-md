import { force } from './evaluate-records.js';
import { EvalError } from './evaluation-error.js';
import type { Evaluation } from './evaluation.js';
import type { Expr, ExprOf } from './types.js';
import { isArray, type ArrayValue, type Cell, type RecordValue, type Value } from './values.js';

/** Record states that hold only evaluated fields (#482): reused, not copied, by the next step. */
const finishedRecords = new WeakSet<RecordValue>();
/** Arrays in states whose records are all finished (CALC-NESTED milestone 4c): reused as they are. */
const finishedArrays = new WeakSet<ArrayValue>();

/**
 * The value that a step of `fold` or `scan` leaves for the next one. `at`: the expression that gave it.
 *
 * A record state is strict and materialized: every field is evaluated before the next step,
 * and the state becomes a plain record of those values. So a long loop never builds a chain
 * of pending fields, or of `with` wrappers that each consult the state before (#514 review);
 * the depth stays the same at every step. An error in any field is the loop's error.
 * A state that is already materialized (a step that gives `y` back) is reused as it is; every
 * field copied costs a step, so a large state can't allocate past the budget (#514 review).
 */
export function createLoopState(mode: ExprOf<'loop'>['mode'], cx: Evaluation): (v: Value, at: Expr) => Value {
  const record = (r: RecordValue, path: string, at: Expr): RecordValue => {
    if (finishedRecords.has(r)) return r;
    const fields = new Map<string, Cell>();
    for (const field of r.names()) {
      cx.budget.step();
      let value: Value;
      try { value = force(r.cell(field)!, cx); }
      catch (e) {
        // A nested field's own error carries its full path: the nested call is outside this try.
        if (!(e instanceof EvalError)) throw e;
        throw new EvalError({ ...e.result, message: `the state of ${mode}, field ${path}${field}: ${e.result.message}` }, e.inFunction);
      }
      fields.set(field, { expr: at, frame: undefined, value: typeof value !== 'object' ? value : isArray(value) ? array(value, `${path}${field}`, at) : record(value, `${path}${field}.`, at) });
    }
    const names = [...fields.keys()];
    const out: RecordValue = { cell: name => fields.get(name), names: () => [...names] };
    finishedRecords.add(out);
    return out;
  };
  // An array in a state (CALC-NESTED milestones 4b, 4c) is evaluated in full and immutable, so it
  // is shared, not copied; but its records' fields are lazy, and each could read the state before,
  // so records in it are materialized too (#529 review). An array is walked once: one already
  // walked, or one that holds only numbers and arrays of them, is reused as it is.
  const array = (a: ArrayValue, path: string, at: Expr): ArrayValue => {
    if (finishedArrays.has(a)) return a;
    let items: Value[] | undefined;
    a.items.forEach((x, i) => {
      const y = typeof x !== 'object' ? x : isArray(x) ? array(x, `${path}[${i}]`, at) : record(x, `${path}[${i}].`, at);
      if (y !== x) (items ??= [...a.items])[i] = y;
    });
    const out = items ? { items } : a;
    finishedArrays.add(out);
    return out;
  };
  return (v, at) => (typeof v !== 'object' ? v : isArray(v) ? array(v, '', at) : record(v, '', at));
}
