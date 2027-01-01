import type { Budget } from './budget.js';
import { shownName } from './internal-names.js';
import type { ExprOf, Result, Span } from './types.js';

/** How an evaluation fails: with the error result that a host gets. `inFunction`: the message already names the function whose body the error is in (#286). */
export class EvalError extends Error {
  constructor(readonly result: Extract<Result, { kind: 'error' }>, readonly inFunction = false) { super(result.message); }
}

/** An error at a place in the source. */
export const failure = (message: string, span: Span): EvalError => new EvalError({ kind: 'error', message, span });

/** A document name that `expr` reads, for a message. */
export const readName = (expr: ExprOf<'ref' | 'arrayRef'>): string => expr.shown ?? shownName(expr.name);

/** For a read of a name, or a call of a function, whose own error is already reported. `name`: as a message shows it. */
export const dependsOnError = (name: string, span: Span): EvalError => failure(`depends on an error in ${name}`, span);

/**
 * Whether an exception is the JS engine running out of stack: a RangeError in V8 and JavaScriptCore
 * ("Maximum call stack size exceeded"), an InternalError in SpiderMonkey ("too much recursion").
 * Any other RangeError (an invalid array length, say) is a bug, and is not this.
 */
export function isStackOverflow(e: unknown): boolean {
  return e instanceof Error && (e instanceof RangeError ? /call stack/i.test(e.message) : e.name === 'InternalError' && /recursion/i.test(e.message));
}

/**
 * The calc error an exception stands for, where an entry point catches it: its own, or the nesting
 * limit's when the JS stack ran out before that limit (a host that raised the limit or calls from
 * deep in its own stack, an engine with a small stack). So no evaluation throws for a document that
 * nests too deeply, whatever the stack. `depth` is the nesting at the entry point. Anything else is
 * a bug, and is thrown again.
 */
export function calcError(e: unknown, budget: Budget, depth: number): EvalError {
  if (e instanceof EvalError) return e;
  if (isStackOverflow(e)) return budget.overflowed(depth);
  throw e;
}
