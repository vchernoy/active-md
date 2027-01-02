import type { Facts, Locals } from './simplify-facts.js';
import { unchanged } from './simplify-unchanged.js';
import type { Expr } from './types.js';

/** At most this many document arrays are simplified nested in one another; see `Visits.array`. */
const MAX_PENDING_ARRAYS = 32;
/**
 * A document array reached by a visit already nested this deeply is put off too. Few arrays can be
 * that deep together: one array's expression nests up to the parser's limit (200 levels by default),
 * so 32 of them in progress would be thousands of levels, more than the stack holds.
 */
const MAX_VISIT_LEVELS = 256;
/** Puts off simplifying a document array nested too deeply in others still in progress. */
class Defer { constructor(readonly array: Expr) {} }

/** Document arrays simplified against a program's facts (#376), shared by its definitions and bindings. */
const simplifiedArrays = new WeakMap<Facts, Map<Expr, Expr>>();
function arraysSimplified(known: Facts): Map<Expr, Expr> {
  let m = simplifiedArrays.get(known);
  if (!m) simplifiedArrays.set(known, m = new Map());
  return m;
}

/** The recursion of one simplification, kept within the JS stack however long a chain of arrays is. */
export type Visits = {
  /** Simplify `e`, where these locals are in scope. */
  visit(e: Expr, scope?: Locals): Expr;
  /**
   * A document array's expression, simplified once, in document scope (#376). An array reads the one
   * before it through a reference carrying that array's whole expression, so simplifying a long chain
   * of arrays nested one visit per array and overflowed the stack. Past MAX_PENDING_ARRAYS arrays in
   * progress, or MAX_VISIT_LEVELS levels of visit (a few arrays of deeply nested expressions overflow
   * as well), the innermost one is put off (Defer): the outermost call simplifies it first, on a fresh
   * stack, and then tries again the array it was simplifying, which now finds it done. Only arrays
   * that visit really reaches are simplified, so a branch it discards stays unvisited; the arrays
   * retried are visited again, which spends more of the budget only on chains that deep.
   */
  array(array: Expr): Expr;
};

/** `rule` simplifies one expression, and calls `visit` for those inside it. */
export function createVisits(known: Facts, rule: (e: Expr, scope: Locals) => Expr): Visits {
  /** Document arrays simplified in this pass (#376), by their checked expression. */
  const done = arraysSimplified(known);
  /** Document arrays being simplified, each reached from the one before. */
  let pending = 0;
  /** How deeply the visit in progress is nested, over all the arrays and function bodies it is in. */
  let level = 0;
  /** An abandoned visit leaves `level` to the one that catches it. */
  const visit = (e: Expr, scope: Locals = new Map()): Expr => {
    level++;
    const simplified = rule(e, scope);
    level--;
    return simplified;
  };
  /**
   * A simplified array stands for itself: a copy of a prepared function is simplified again, and must read the same array.
   * One that is as it was written stays the same object, as a session knows by it what the array takes (#925).
   */
  const keep = (array: Expr, simplified: Expr): Expr => {
    const kept = unchanged(array, simplified) ? array : simplified;
    done.set(array, kept).set(kept, kept);
    return kept;
  };
  const simplifyArray = (array: Expr): Expr => {
    const finished = done.get(array);
    if (finished) return finished;
    if (pending >= MAX_PENDING_ARRAYS || (pending > 0 && level >= MAX_VISIT_LEVELS)) throw new Defer(array);
    if (pending > 0) {
      pending++;
      try { return keep(array, visit(array)); }
      finally { pending--; }
    }
    const todo = [array];
    const base = level;
    while (todo.length) {
      const next = todo[todo.length - 1]!;
      if (done.has(next)) { todo.pop(); continue; }
      pending = 1;
      try { keep(next, visit(next)); todo.pop(); }
      catch (error) { if (!(error instanceof Defer)) throw error; todo.push(error.array); level = base; }
      finally { pending = 0; }
    }
    return done.get(array)!;
  };
  return { visit, array: simplifyArray };
}
