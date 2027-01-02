import { asNumber } from './as-number.js';
import { whole } from './record-form.js';
import { tooDeep, tooManyLeaves } from './record-limits.js';
import type { Report } from './resolve-report.js';
import type { Scope } from './resolve-scope.js';
import { arrayOf, arrayType, ofType, openArray, placeholder, typeName, typeOf, unresolved, type Resolve, type Resolved } from './resolved.js';
import { refineType, whyDifferent } from './shape-match.js';
import { copies } from './shape-sizes.js';
import { arrayHoldsRecords, elementType, holdsUnknown, isArrayType, isShape, type Type } from './shapes.js';
import { fieldList, fieldTypeName, kindName } from './type-names.js';
import type { Expr, FieldType, Span } from './types.js';

/** Loops over an array: `for` gives an array of its bodies, `fold` and `scan` carry a state from step to step. */

type For = Extract<Expr, { kind: 'for' }>;
type Loop = Extract<Expr, { kind: 'loop' }>;

/** A fold's body is checked again at most this many times while `[]` in its state takes types (milestone 4c). */
const MAX_REFINES = 4;
/** And at most this many times in all for one expression, so nested folds stay cheap to check. */
const MAX_ALL_REFINES = 256;

/**
 * What a loop runs over: its array, and the type of an element: a number, or a run-time record
 * (#507) or array (milestone 4c). `[]` has no elements, so its element is left open: the body
 * type-checks with any fields. A source with an error leaves it open too.
 */
function loopSource(word: string, source: Resolved, span: Span, report: Report): { from: Expr; element: Type } {
  if (source.t === 'array') return { from: source.expr, element: elementType(arrayType(source)) };
  if (source.t === 'unknown') return { from: source.expr, element: 'unknown' };
  report.error(span, `${word} needs an array after "in", such as [1, 2, 3] or range(1, 10); this is ${source.t === 'record' ? 'a record' : typeName(source)}`);
  return { from: placeholder(span), element: 'unknown' };
}

/** `for x in xs if filter do body`. The name is visible in the filter and the body. */
export function resolveFor(e: For, resolve: Resolve, scope: Scope, report: Report): Resolved {
  const source = resolve(e.source);
  const { from, element } = loopSource('for', source, e.source.span, report);
  scope.enterValues(new Map([[e.name, element]]));
  const filter = e.filter ? asNumber(resolve(e.filter), report.problems) : undefined;
  const body = resolve(e.body);
  scope.leave();
  // A body that is an array gives an array of arrays (milestone 4c): `for i in range(1, n) do range(1, i)`.
  if (body.t === 'array' && tooDeep({ of: arrayType(body) }, e.span, report.problems)) return unresolved(e.span);
  if (body.t === 'record' && tooManyLeaves(body.shape, e.body.span, report.problems)) return unresolved(e.span);
  const expr: Expr = { ...e, source: from, ...(filter ? { filter } : {}), body: whole(body) };
  // A column of a name with an error: what it holds isn't known, so its readers say nothing more.
  if (body.t === 'unknown' && source.t === 'unknown' && !scope.hasLocals()) return { t: 'unknown', expr };
  return body.t === 'unknown' ? openArray(expr) : arrayOf(expr, typeOf(body));
}

/**
 * fold/scan (#451) over an array of numbers, records (CALC-NESTED milestone 4a) or arrays
 * (milestone 4c). The state is a number, a string, a record with the same shape at every step
 * (milestone 2, #482), or an array of the same type at every step (milestone 4c).
 */
export function createFoldRule(resolve: Resolve, scope: Scope, report: Report): (e: Loop) => Resolved {
  let refines = 0;

  const resolveBody = (e: Loop, element: Type, state: Type): Resolved => {
    scope.enterValues(new Map([[e.state, state], [e.name, element]]));
    const step = resolve(e.body);
    scope.leave();
    return step;
  };
  /**
   * The body, resolved for a state that starts with type `state`, and the state's type. A `[]` in the initial value
   * takes the type a step gives it (milestone 4b), and the body is checked again with that type, until a step gives the
   * state's own type: so `[]` in a state type still means an empty array at every step (milestone 4c). An unknown field
   * takes a type in the same way. Undefined after reporting that this doesn't end.
   */
  const resolveStep = (e: Loop, element: Type, initial: FieldType): { state: FieldType; step: Resolved } | undefined => {
    let state = initial;
    const mark = report.mark(), forgetEarlyReads = scope.markEarlyReads();
    for (let tries = 0; ; tries++) {
      const step = resolveBody(e, element, state);
      const given = typeOf(step);
      const next = given !== 'unknown' && fits(state, given) ? refineType(state, given) : state;
      if (next === state) return { state, step };
      if (tries >= MAX_REFINES || ++refines > MAX_ALL_REFINES) {
        // With an unknown field nobody can tell whether it ends.
        if (holdsUnknown(initial)) return { state: initial, step };
        report.error(e.body.span, `each step of ${e.mode} gives the state a new type, ${fieldTypeName(next)}, so it has no single type; give the initial value its full type`);
        return undefined;
      }
      report.rewind(mark);
      forgetEarlyReads();
      state = next;
    }
  };

  return e => {
    const first = resolve(e.init);
    if (first.t === 'record' && tooManyLeaves(first.shape, e.init.span, report.problems)) return unresolved(e.span);
    const init = whole(first), initial = typeOf(first);
    const { from, element } = loopSource(e.mode, resolve(e.over), e.over.span, report);
    // An initial value left open by an error reported elsewhere (or an element of []): the
    // state stays open too, so its uses report nothing more.
    if (initial === 'unknown') {
      const step = resolveBody(e, element, initial);
      return { t: 'unknown', expr: { ...e, init, over: from, body: whole(step), open: typeOf(step) } };
    }
    const resolved = resolveStep(e, element, initial);
    if (!resolved) return unresolved(e.span);
    const { state, step } = resolved;
    const given = typeOf(step);
    if (given !== 'unknown' && !fits(state, given)) report.error(e.body.span, wrongStep(e.mode, state, given));
    if (isArrayType(state) && e.mode === 'scan' && tooDeep({ of: state }, e.span, report.problems)) return unresolved(e.span);
    // A step of another kind can't stand in for the state.
    const body = given === 'unknown' || kindName(given) === kindName(state) ? whole(step) : init;
    const expr: Expr = { ...e, init, over: from, body, ...stateFields(state), ...(given === 'unknown' || holdsUnknown(given) || holdsUnknown(state) ? { open: state } : {}) };
    if (e.mode === 'scan') return arrayOf(expr, state);
    // A document record's fields are separate definitions that each read this fold: `shared` lets
    // them compute it once per pass (the simplifier's copies keep the same object).
    return ofType(state, isShape(state) ? { ...expr, shared: {} } : expr, e.span);
  };
}

/** Whether a step of type `given` can be the next state; `[]` in either may still take the other's type. */
const fits = (state: FieldType, given: FieldType): boolean => kindName(state) === kindName(given) && !whyDifferent(state, given);

/** Why a step of type `given` can't be the next state. */
function wrongStep(mode: Loop['mode'], state: FieldType, given: FieldType): string {
  const next = `each step of ${mode} gives the next state,`;
  if (isShape(state) && isShape(given)) {
    const fields = fieldList(state) === fieldList(given) ? '' : `: { ${fieldList(state)} } and this step's { ${fieldList(given)} }`;
    return `${next} a record of the initial value's type${fields}; ${whyDifferent(state, given)}`;
  }
  if (isArrayType(given) && !isArrayType(state)) return `${next} ${fieldTypeName(state)}; this is an array`;
  return `${next} ${fieldTypeName(state)} like the initial value; this is ${fieldTypeName(given)}`;
}

/**
 * What copying a state costs beside the step itself: for a record a step per field, nested ones included; an array field is
 * shared, one step. An array state is shared, never copied, but one of records has its records materialized at each step
 * (#529 review): a cost known only at run time.
 */
function stateFields(state: FieldType): { stateFields?: number } {
  if (isShape(state)) return { stateFields: copies(state) };
  return isArrayType(state) && arrayHoldsRecords(state) ? { stateFields: Infinity } : {};
}
