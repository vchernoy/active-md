/** Evaluates one expression for a host: a number, a string, an array or the changes of an action. An error of Calc is a result, never thrown. */
import { Budget } from './budget.js';
import { calcError, failure } from './evaluation-error.js';
import { Evaluation, type Lookup } from './evaluation.js';
import type { Frame } from './frames.js';
import { fromInput, hostValue } from './host-values.js';
import { DEFAULT_LIMITS, type ArrayResult, type Expr, type InputRecord, type InputValue, type NoneResult, type Result, type ResultArray, type ResultRecord, type ScalarResult } from './types.js';
import { isArray, isNone, num, type Cell, type Maybe, type RecordValue } from './values.js';

/** Evaluate one expression. Never throws for calc errors; returns an error result instead. A missing number (#547) gives `{ kind: 'none' }`. */
export function evaluateExpr(expr: Expr, lookup: Lookup, budget = new Budget(DEFAULT_LIMITS.maxSteps)): Result | NoneResult {
  const result = evaluateDisplay(expr, lookup, budget);
  return result.kind === 'string' ? { kind: 'error', message: 'this is a string, not a number', span: expr.span } : result;
}

/** Evaluate a scalar binding. Strings remain opaque text and are never coerced to numbers. */
export function evaluateDisplay(expr: Expr, lookup: Lookup, budget = new Budget(DEFAULT_LIMITS.maxSteps)): ScalarResult {
  const depth = budget.nesting();
  try {
    // A tight budget, a nesting limit the source might reach (#275), or a failed name: evaluate the original.
    if (expr.source && (budget.own() < (expr.sourceCost ?? Infinity) || budget.room() < (expr.sourceDepth ?? 0) || expr.guards?.some(name => lookup(name)?.kind === 'error'))) expr = expr.source;
    const value = new Evaluation(lookup, budget).evaluate(expr);
    if (typeof value === 'string') return { kind: 'string', value };
    if (isNone(value)) return { kind: 'none' };
    if (typeof value !== 'number') return { kind: 'error', message: 'the result is a record; use one of its fields', span: expr.span };
    return { kind: 'value', value };
  } catch (e) {
    return calcError(e, budget, depth).result;
  }
}

/**
 * Evaluate an array-valued expression for a host (#406): its elements, frozen, or an error result.
 * `element`: what the array's type holds, strings, records (#507, also `true`) or arrays (CALC-NESTED
 * milestone 4c), so its result has that form even when it is empty; left out, an array of numbers
 * (or of whatever its first element is).
 */
export function evaluateArray(expr: Expr, lookup: Lookup, budget = new Budget(DEFAULT_LIMITS.maxSteps), name = 'the array', element: boolean | 'record' | 'array' | 'string' = false): ArrayResult | Extract<Result, { kind: 'error' }> {
  const depth = budget.nesting();
  const cx = new Evaluation(lookup, budget);
  try {
    const value = cx.evaluate(expr);
    if (!isArray(value)) return { kind: 'error', message: 'this is not an array', span: expr.span };
    // An array of numbers; a missing one (#547) is null for a host.
    if (!element && value.items.every(x => typeof x === 'number' || isNone(x))) return Object.freeze({ kind: 'array' as const, items: Object.freeze((value.items as readonly Maybe[]).map(x => (isNone(x) ? null : x))) });
    const kind = element === 'string' || (!element && typeof value.items[0] === 'string') ? 'string'
      : element === 'array' || (!element && isArray(value.items[0]!)) ? 'array' : 'record';
    // An array of records (#507) or of arrays (milestone 4c): every field is evaluated, and every node written is counted.
    const count = { n: 1, bytes: 0 };
    const items = value.items.map((x, i) => {
      const item = hostValue(x, `${name}[${i}]`, expr, cx, count);
      if (typeof item === 'number' || item === null || (typeof item === 'string') !== (kind === 'string') || Array.isArray(item) !== (kind === 'array')) throw failure('the elements of an array have one type', expr.span);
      return item;
    });
    if (kind === 'string') return Object.freeze({ kind: 'array' as const, element: 'string' as const, items: Object.freeze(items as string[]) });
    if (kind === 'array') return Object.freeze({ kind: 'array' as const, element: 'array' as const, items: Object.freeze(items as ResultArray[]) });
    return Object.freeze({ kind: 'array' as const, element: 'record' as const, items: Object.freeze(items as ResultRecord[]) });
  } catch (e) {
    return calcError(e, budget, depth).result;
  }
}

/** @internal Materialize a checked record once. All output fields must succeed before a write. */
export function evaluateChanges(expr: Expr, lookup: Lookup, budget: Budget, edit?: InputValue, guard?: { condition: Expr; message: string }): ReadonlyMap<string, InputValue> | string {
  const depth = budget.nesting();
  const cx = new Evaluation(lookup, budget);
  try {
    // The guard and action share the same event, committed state and step budget.
    const frame = edit === undefined ? undefined : eventFrame(edit, expr, budget);
    if (guard && num(cx.evaluate(guard.condition, frame), guard.condition) === 0) return guard.message;
    const record = cx.evaluate(expr, frame);
    if (typeof record !== 'object' || isArray(record)) return 'apply needs a record of input values';
    const result = hostValue(record, 'apply', expr, cx, { n: 0, bytes: 0, present: true });
    // checkApply has already checked the shape. Never use a field as a property on a mutable object.
    return new Map(Object.entries(result as InputRecord) as [string, InputValue][]);
  } catch (e) {
    return calcError(e, budget, depth).result.message;
  }
}

/** The frame in which an action reads what the reader edited, as `event.value`. */
function eventFrame(edit: InputValue, expr: Expr, budget: Budget): Frame {
  const cell: Cell = { expr, frame: undefined, value: fromInput(edit, expr, budget) };
  const event: RecordValue = { names: () => ['value'], cell: name => name === 'value' ? cell : undefined };
  return { defs: new Map([['event', expr]]), values: new Map([['event', event]]) };
}
