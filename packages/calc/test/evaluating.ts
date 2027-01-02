import { Budget } from '../src/budget.js';
import { EvalError } from '../src/evaluation-error.js';
import { Evaluation, type Lookup } from '../src/evaluation.js';
import type { Expr, Span } from '../src/index.js';
import type { Value } from '../src/values.js';
import { written } from './expression-helpers.js';

export const span: Span = { block: 'b', start: 3, end: 5, line: 1, column: 4 };

/** Evaluates expressions by hand, and lists the names that they read. Names that aren't in `names` are unknown. */
export function evaluating(names: Record<string, number | string | 'error'> = {}, budget = new Budget(10_000)) {
  const reads: string[] = [];
  const lookup: Lookup = name => {
    reads.push(name);
    const v = names[name];
    return v === undefined ? undefined : v === 'error' ? { kind: 'error', message: 'broken' } : typeof v === 'string' ? { kind: 'string', value: v } : { kind: 'value', value: v };
  };
  return { cx: new Evaluation(lookup, budget), budget, reads };
}

/** The message of the error that `run` fails with. */
export function failure(run: () => unknown): string {
  try { run(); } catch (e) { if (e instanceof EvalError) return e.result.message; throw e; }
  throw new Error('no error');
}

/** An expression as the document `text` followed by it writes it, with `k`, `m` and the text `w` as inputs. */
export const expression = (source: string, text = ''): Expr => written(`input k = 1 in 0..9\ninput m = 2 in 0..9\ninput w = "a"\n${text}\ny = ${source}`).of('y');

/** A value with its records and arrays written out. */
export function plain(v: Value, cx: Evaluation): unknown {
  if (typeof v === 'symbol') return null;
  if (typeof v !== 'object') return v;
  if ('items' in v) return v.items.map(x => plain(x, cx));
  return Object.fromEntries(v.names().map(name => { const cell = v.cell(name)!; return [name, plain(cell.value ?? cx.evaluate(cell.expr, cell.frame), cx)]; }));
}
