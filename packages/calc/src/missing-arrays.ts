import { narrow } from './missing-conditions.js';
import { unknownCutter } from './missing-open.js';
import type { Analysis, Rule } from './missing-rule.js';
import { inside, type Place } from './missing-scope.js';
import { depthOf, elementOf, PRESENT, type Missing } from './missing-values.js';
import type { Type } from './shapes.js';
import type { Expr } from './types.js';

/** What arrays hold, made by a literal, a `for` or a `scan`, and what is read from them by an index or a `fold`. */

export const analyseArray: Rule<'array'> = (e, at, { value, values }) => {
  let of = PRESENT;
  for (const item of e.items) of = values.join(of, value(item, at));
  return values.arrayOf(of);
};

export const analyseIndex: Rule<'index'> = (e, at, { value, needs }) => {
  const of = value(e.of, at);
  needs.check(e.index, value(e.index, at), at, 'an index needs a number');
  return elementOf(of);
};

export const analyseFor: Rule<'for'> = (e, at, cx) => {
  const { value, needs, values } = cx;
  let each = inside(at, new Map([[e.name, elementOf(value(e.source, at))]]));
  if (e.filter) {
    needs.check(e.filter, value(e.filter, each), each, 'a condition needs a number');
    each = narrow(e.filter, true, each, cx);
  }
  return values.arrayOf(value(e.body, each));
};

export const analyseLoop: Rule<'loop'> = (e, at, cx) => {
  const init = cx.value(e.init, at), element = elementOf(cx.value(e.over, at));
  const { state, step } = steadyState(init, e.body, s => inside(at, new Map([[e.state, s], [e.name, element]])), cx, e.open);
  // A fold over no elements is its initial value; a scan holds only the states after a step.
  return e.mode === 'scan' ? cx.values.arrayOf(step) : state;
};

/** How many arrays and records deep the steps of a loop are followed in a part of the state without a known type. */
const OPEN_DEPTH = 6;

/**
 * What the state of a loop can be after any number of steps, and after one or more. Each round adds at least one place that
 * can be missing and a type has finitely many, so this ends; the rounds are charged like any other work. `open` is the
 * state's type where that or a step's isn't fully known, as `first` or `body` has an error: each round could nest an
 * unknown part deeper. There only places up to a fixed depth count, or to that of the first step, which are finitely many too.
 */
export function steadyState(first: Missing, body: Expr, scope: (state: Missing) => Place, { value, values }: Pick<Analysis, 'value' | 'values'>, open?: Type): { state: Missing; step: Missing } {
  let cut: ReturnType<typeof unknownCutter> | undefined;
  for (let state = first; ;) {
    const step = value(body, scope(state));
    cut ??= unknownCutter(Math.max(OPEN_DEPTH, depthOf(step)), values);
    const next = values.join(state, open === undefined ? step : cut(step, open));
    if (next === state) return { state, step };
    state = next;
  }
}
