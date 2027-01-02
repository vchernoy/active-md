import { endsInNone } from './expr-facts.js';
import { show, type Term } from './infer-types.js';
import { holdsLoose, unify } from './infer-unify.js';
import type { Inference, Walked } from './inference.js';
import { onlyNumbers } from './resolved.js';
import type { ExprOf } from './types.js';

/** A list: every element has the same type, numbers, records of one shape (#507) or arrays of one type (milestone 4c). */
export function inferArray(e: ExprOf<'array'>, { store, walk, fail }: Inference): Walked {
  const of = store.fresh();
  const items = e.items.map((item, i) => {
    const w = walk(item);
    const why = unify(store, of, w.t);
    if (why && endsInNone(item)) fail(item.span, onlyNumbers(show(store, of)));
    else if (why) fail(item.span, `every element of an array has the same type: element ${i + 1} ${why}`);
    return w.e;
  });
  return { t: { k: 'arr', of }, e: { ...e, items } };
}

/** `for`: its name is an element of the source: a number, a record (#507) or an array (milestone 4c). */
export function inferFor(e: ExprOf<'for'>, cx: Inference): Walked {
  const source = cx.operands.array(cx.walk(e.source), e.source, 'for needs an array after "in", such as [1, 2, 3] or range(1, 10)');
  cx.scopes.enter([[e.name, source.of]]);
  const filter = e.filter ? cx.operands.number(cx.walk(e.filter), e.filter) : undefined;
  const body = cx.walk(e.body);
  cx.scopes.leave();
  return { t: { k: 'arr', of: body.t }, e: { ...e, source: source.e, ...(filter ? { filter } : {}), body: body.e } };
}

/**
 * `fold` and `scan` (#451): the state is a number, a record (CALC-NESTED milestone 2, #482) or an array (milestone 4c),
 * of the same type at every step. The element is one of these too, as for `for`.
 */
export function inferLoop(e: ExprOf<'loop'>, cx: Inference): Walked {
  const init = cx.walk(e.init);
  const over = cx.operands.array(cx.walk(e.over), e.over, `${e.mode} needs an array after "in", such as [1, 2, 3] or range(1, 10)`);
  // Before the body and after it: what a step gives can take the place of an unknown part, or bring one in.
  const loose = holdsLoose(cx.store, init.t);
  cx.scopes.enter([[e.state, init.t], [e.name, over.of]]);
  const body = cx.walk(e.body);
  cx.scopes.leave();
  checkStep(e, init.t, body.t, cx);
  const node: ExprOf<'loop'> = { ...e, init: init.e, over: over.e, body: body.e, ...(loose || holdsLoose(cx.store, init.t) ? { open: true } : {}) };
  cx.notes.loops(node, init.t);
  return { t: e.mode === 'scan' ? { k: 'arr', of: init.t } : init.t, e: node };
}

/** A step must give the next state, so it has the type of the initial value. */
function checkStep(e: ExprOf<'loop'>, state: Term, step: Term, { store, fail }: Inference): void {
  // As the message names them: unifying can fix an open type.
  const next = `each step of ${e.mode} gives the next state, ${show(store, state)} like the initial value`;
  const from = store.prune(state).k, arrayStep = store.prune(step).k === 'arr' && from !== 'arr' && from !== 'var';
  const why = unify(store, state, step);
  if (why) fail(e.body.span, arrayStep ? `${next}; this is an array` : `${next}; this step ${why}`);
}

/** `xs[i]` (#406): a number, a record (#507) or an array (milestone 4c). */
export function inferIndex(e: ExprOf<'index'>, { operands, walk }: Inference): Walked {
  const of = operands.array(walk(e.of), e.of, 'only an array can be indexed, such as xs[0]');
  return { t: of.of, e: { ...e, of: of.e, index: operands.number(walk(e.index), e.index) } };
}
