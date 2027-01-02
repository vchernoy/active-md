import type { Evaluation } from './evaluation.js';
import { valueFrame, type Frame } from './frames.js';
import { createLoopState } from './loop-state.js';
import type { Expr, ExprOf } from './types.js';
import { array, items, type Value } from './values.js';

/**
 * `fold` and `scan` (#451): the state starts at the initial value; each element's body gives the next
 * state. Each element binds the state and the element in a frame of their own.
 * The state is a number, a record (CALC-NESTED milestone 2, #482) or an array (milestone 4c);
 * the type checker keeps it the same type at every step.
 */
export function evalLoop(expr: ExprOf<'loop'>, cx: Evaluation, frame: Frame | undefined): Value {
  if (expr.shared && !frame) return sharedLoop(expr, expr.shared, cx);
  const stateOf = createLoopState(expr.mode, cx);
  let state = stateOf(cx.evaluate(expr.init, frame), expr.init);
  // Elements are numbers, records (CALC-NESTED milestone 4a) or arrays (4c); a record element's fields stay lazy, as in `for`.
  const source = items(cx.evaluate(expr.over, frame), expr.over);
  const out: Value[] = [];
  const defs = new Map<string, Expr>([[expr.state, expr.init], [expr.name, expr.over]]);
  for (const item of source) {
    cx.budget.step();
    const each = valueFrame(defs, new Map<string, Value>([[expr.state, state], [expr.name, item]]), frame);
    state = stateOf(cx.evaluate(expr.body, each), expr.body);
    if (expr.mode === 'scan') out.push(state);
  }
  return expr.mode === 'scan' ? array(out, expr) : state;
}

/** A record fold read in document scope: the same value for every field read from it (#514 review), run once in a pass. `key`: what its readers share. */
function sharedLoop(expr: ExprOf<'loop'>, key: object, cx: Evaluation): Value {
  const { loops, reuse } = cx.budget.pass, done = loops.get(key);
  if (done !== undefined) {
    reuse?.read(key, expr, cx.budget);
    return done;
  }
  const { shared: _, ...own } = expr;
  let state = reuse?.take(key, expr, cx, own);
  if (state === undefined) {
    const build = reuse?.start(cx.budget);
    try {
      state = cx.evaluate(own);
      reuse?.finish(build, key, expr, state, cx.budget);
    } catch (error) { reuse?.fail(build); throw error; }
  }
  loops.set(key, state);
  return state;
}
