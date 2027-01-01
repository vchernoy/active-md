import { arrayFunction, builtin, takes } from './builtins.js';
import { describe } from './expr-facts.js';
import { named } from './infer-operands.js';
import { instantiate } from './infer-signature.js';
import { ARR, NUM, show, STR, type Term } from './infer-types.js';
import { unify } from './infer-unify.js';
import type { Inference, Walked } from './inference.js';
import { calleeName } from './internal-names.js';
import { moduleArguments } from './module-arguments.js';
import { formatProblem, joinProblem } from './text.js';
import type { ExprOf, Signature } from './types.js';

type Call = ExprOf<'call'>;

/**
 * A call: a function of the document or a name of the body hides a built-in one, as at the top level. What is left at
 * the end is a built-in function of numbers, or a call that must fit the signature of a document function.
 */
export function inferCall(e: Call, cx: Inference): Walked {
  const { store, scopes, sigs, fail } = cx;
  if (e.qualifier && scopes.lookup(e.qualifier) !== undefined) fail(e.span, `"${e.qualifier}" is a local name here, not a module`);
  const overArrays = arrayFunction(e.fn);
  if (overArrays && sigs(e.fn) === undefined && scopes.lookup(e.fn) === undefined && takes(overArrays, e.args.length)) return inferArrayFunction(e, cx);
  if ((e.fn === 'min' || e.fn === 'max') && e.args.length === 1 && scopes.lookup(e.fn) === undefined && !sigs(e.fn)) return inferExtremum(e, cx);
  const { args, expr } = moduleArguments<Term>(e, cx.walk, t => {
    const type = store.prune(t);
    return type.k === 'rec' ? type.fields : undefined;
  }, fail);
  if (builtin(e.fn)) return { t: NUM, e: { ...e, args: args.map((w, i) => cx.operands.number(w, e.args[i]!)) } };
  const sig = !e.qualifier && scopes.lookup(e.fn) !== undefined ? undefined : sigs(e.fn);
  if (!sig || sig.params.length !== args.length) return { t: store.unknown(), e: expr };
  return { t: fitted(e, sig, args, cx), e: expr };
}

/** The result of a call whose arguments must fit the signature of its function. */
function fitted(e: Call, sig: Signature, args: readonly Walked[], { store, pending, fail }: Inference): Term {
  // The fields of a module's override record are all written at that record.
  const at = e.moduleKeys ? args.map(() => e.args[0]!) : e.args;
  const copy = instantiate(store, sig);
  copy.params.forEach((p, i) => {
    const why = unify(store, p, args[i]!.t);
    if (why) fail(at[i]!.span, `argument ${i + 1 - (e.authored?.hidden ?? 0)} of ${calleeName(e)} ${why}`);
  });
  pending.call({ fn: calleeName(e), sig, copy, span: e.span, args: at });
  return copy.result;
}

/** The functions over arrays (#376), and `isNone`, `text` and `join`. */
function inferArrayFunction(e: Call, { store, operands, walk, fail }: Inference): Walked {
  switch (e.fn) {
    case 'range': return { t: ARR, e: { ...e, args: e.args.map(a => operands.number(walk(a), a)) } };
    // isNone (#547) takes one number, missing or not.
    case 'isNone': return { t: NUM, e: { ...e, args: [operands.number(walk(e.args[0]!), e.args[0]!)] } };
    case 'text': {
      const problem = formatProblem(e);
      if (problem) fail(problem.span, problem.message);
      return { t: STR, e: { ...e, args: [operands.number(walk(e.args[0]!), e.args[0]!), e.args[1]!] } };
    }
    case 'join': return { t: STR, e: { ...e, args: e.args.map(a => {
      const w = walk(a);
      if (unify(store, STR, w.t)) fail(a.span, joinProblem(show(store, w.t), store.prune(w.t).k === 'num', describe(a)));
      return w.e;
    }) } };
    // len takes any array; sum, mean, all and any take numbers (#507).
    default: {
      const at = e.args[0]!;
      const xs = operands.array(walk(at), at, `${e.fn} needs an array, such as [1, 2, 3], range(1, 10) or for x in … do …`);
      return { t: NUM, e: { ...e, args: [e.fn === 'len' ? xs.e : operands.numbers(xs, at, e.fn)] } };
    }
  }
}

/**
 * `min` or `max` of one value, which takes a number or an array, as at the top level. A value whose type is still open
 * (a parameter used nowhere else) stays open, so the function takes either (#409 review).
 */
function inferExtremum(e: Call, { store, operands, pending, walk, fail }: Inference): Walked {
  const at = e.args[0]!;
  const only = walk(at);
  const t = store.prune(only.t);
  if (t.k === 'arr') return { t: NUM, e: { ...e, args: [operands.numbers({ e: only.e, of: t.of }, at, e.fn)] } };
  if (t.k === 'str') fail(at.span, `${named(at)} is a string; ${e.fn} takes a number or an array`);
  else if (t.k === 'rec' || (t.k === 'var' && store.needed(t)?.size)) fail(at.span, `${named(at)} is a record; ${e.fn} takes a number or an array`);
  else if (t.k === 'var') pending.extremum(e.fn, only.t, at);
  return { t: NUM, e: { ...e, args: [only.e] } };
}
