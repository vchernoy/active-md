import { force } from './evaluate-records.js';
import { failure } from './evaluation-error.js';
import type { Evaluation } from './evaluation.js';
import type { Expr } from './types.js';
import { isArray, isNone, type Value } from './values.js';

/**
 * Structural equality (R7, #327): the same fields, each equal. Every field of both sides is
 * read, in the left side's written order, even after a difference, so an error in any field is
 * reported. Each field compared costs a step.
 * Arrays (#507) compare by length first: different lengths are not equal, and no element is read.
 * Equal lengths compare every element in order, even after a difference, each costing a step.
 */
export function equal(a: Value, b: Value, expr: Expr, cx: Evaluation): boolean {
  if (isNone(a) || isNone(b)) throw failure('a missing number can\'t be compared; use isNone(…) or ?? first', expr.span);
  if (typeof a === 'string' || typeof b === 'string') {
    if (typeof a !== 'string' || typeof b !== 'string') throw failure('a string can only be compared with a string', expr.span);
    // Charge both UTF-16 lengths before comparing, independent of common prefix or interning.
    cx.budget.step(a.length + b.length);
    return a === b;
  }
  if (isArray(a) && isArray(b)) {
    cx.budget.step();
    if (a.items.length !== b.items.length) return false;
    cx.budget.enter();
    try {
      let same = true;
      for (let i = 0; i < a.items.length; i++) {
        cx.budget.step();
        const l = a.items[i]!, r = b.items[i]!;
        if (typeof l === 'number' && typeof r === 'number' ? l !== r : !equal(l, r, expr, cx)) same = false;
      }
      return same;
    } finally { cx.budget.leave(); }
  }
  if (isArray(a) || isArray(b)) throw failure('an array can only be compared with an array', expr.span);
  if (typeof a === 'number' || typeof b === 'number') {
    if (typeof a === 'number' && typeof b === 'number') return a === b;
    throw failure('a record can\'t be compared with a number', expr.span);
  }
  cx.budget.enter();
  try {
    const names = a.names();
    const other = b.names();
    // Mostly the order is the same. Otherwise a set: to search the list for each name isn't counted, and can be long.
    let all: Set<string> | undefined;
    if (names.length !== other.length || other.some((n, i) => n !== names[i] && !(all ??= new Set(names)).has(n))) throw failure('records with different fields can\'t be compared', expr.span);
    let same = true;
    for (const name of names) {
      cx.budget.step();
      const l = force(a.cell(name)!, cx), r = force(b.cell(name)!, cx);
      if (!equal(l, r, expr, cx)) same = false;
    }
    return same;
  } finally { cx.budget.leave(); }
}
