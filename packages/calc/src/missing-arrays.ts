import { narrow } from './missing-conditions.js';
import type { Analysis, Rule } from './missing-rule.js';
import { inside, type Place } from './missing-scope.js';
import { elementOf, PRESENT, type Missing } from './missing-values.js';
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

/** How often the steps of a loop with an open state are followed. */
const OPEN_ROUNDS = 4;

/**
 * What the state of a loop can be after any number of steps, and after one or more. Each round adds at least one place that
 * can be missing and a type has finitely many, so this ends; the rounds are charged like any other work. An `open` state
 * has no known type, as `first` or `body` has an error, and each round could nest it deeper. It gets a few rounds, as a step can
 * have a problem with what an earlier one gives.
 */
export function steadyState(first: Missing, body: Expr, scope: (state: Missing) => Place, { value, values }: Pick<Analysis, 'value' | 'values'>, open = false): { state: Missing; step: Missing } {
  for (let state = first, round = 1; ; round++) {
    const step = value(body, scope(state));
    const next = values.join(state, step);
    if (next === state || (open && round === OPEN_ROUNDS)) return { state: next, step };
    state = next;
  }
}
