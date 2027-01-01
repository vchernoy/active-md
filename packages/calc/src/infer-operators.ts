import { endsInNone } from './expr-facts.js';
import { NUM, show, type Term } from './infer-types.js';
import { unify } from './infer-unify.js';
import type { Inference, Walked } from './inference.js';
import { onlyNumbers } from './resolved.js';
import { PLUS_STRING } from './text.js';
import type { Expr, ExprOf } from './types.js';

/** `-x` and `not x`. */
export function inferUnary(e: ExprOf<'neg' | 'not'>, { operands, walk }: Inference): Walked {
  return { t: NUM, e: { ...e, arg: operands.number(walk(e.arg), e.arg) } };
}

/** `a ?? b` (#547): both are numbers. */
export function inferCoalesce(e: ExprOf<'coalesce'>, { operands, walk }: Inference): Walked {
  return { t: NUM, e: { ...e, left: operands.number(walk(e.left), e.left), right: operands.number(walk(e.right), e.right) } };
}

export function inferBinary(e: ExprOf<'bin'>, cx: Inference): Walked {
  const left = cx.walk(e.left), right = cx.walk(e.right);
  if (e.op === '==' || e.op === '!=') return equality(e, left, right, cx);
  if (e.op === 'in') return membership(e, left, right, cx);
  return arithmetic(e, left, right, cx);
}

/** `==` and `!=` compare any two values of the same type, records structurally (#327). */
function equality(e: ExprOf<'bin'>, left: Walked, right: Walked, { store, notes, fail }: Inference): Walked {
  const why = unify(store, left.t, right.t);
  const none = e.left.kind === 'none' ? { at: e.left, other: right } : e.right.kind === 'none' ? { at: e.right, other: left } : undefined;
  if (why && none) fail(none.at.span, onlyNumbers(show(store, none.other.t)));
  else if (why) fail(e.right.span, `the two sides of ${e.op} must have the same type: the right side ${why}`);
  const out: ExprOf<'bin'> = { ...e, left: left.e, right: right.e };
  notes.compares(out, left.t);
  return { t: NUM, e: out };
}

/**
 * `e in xs` (#423) is `e == x` for each element x: the left side takes the element type, as one side of == takes the
 * other's. A type that can never be it is an error at the `in`, once the record fields that the rest of the body reads
 * from the left side are known.
 */
function membership(e: ExprOf<'bin'>, left: Walked, right: Walked, { operands, pending }: Inference): Walked {
  const source = operands.array(right, e.right, 'in needs an array on the right, such as [1, 2, 3]');
  const out: ExprOf<'bin'> = { ...e, left: left.e, right: source.e };
  pending.membership(out, left.t, source.of);
  return { t: NUM, e: out };
}

function arithmetic(e: ExprOf<'bin'>, left: Walked, right: Walked, { store, operands, fail }: Inference): Walked {
  // + with text beside it (#551): say how text is built, once per string.
  const side = (w: Walked, at: Expr): Expr => {
    if (e.op !== '+' || store.prune(w.t).k !== 'str') return operands.number(w, at);
    fail(at.span, PLUS_STRING);
    return w.e;
  };
  return { t: NUM, e: { ...e, left: side(left, e.left), right: side(right, e.right) } };
}

export function inferIf(e: ExprOf<'if'>, cx: Inference): Walked {
  const walked: Walked[] = [];
  // A plain loop: `map` would put two more frames on the stack at each level.
  for (let i = 0; i < e.args.length; i++) walked.push(cx.walk(e.args[i]!));
  return branches(e, walked, cx);
}

/** Conditions are numbers, and the branches have one type. */
function branches(e: ExprOf<'if'>, walked: readonly Walked[], { store, operands, fail }: Inference): Walked {
  const isBranch = (i: number): boolean => i % 2 === 1 || i === walked.length - 1;
  const args: Expr[] = [];
  let result: Term | undefined;
  walked.forEach((w, i) => {
    if (!isBranch(i)) { args.push(operands.number(w, e.args[i]!)); return; }
    args.push(w.e);
    if (!result) { result = w.t; return; }
    const why = unify(store, result, w.t);
    if (!why) return;
    // `none` joins numbers only (#547): the branch that gives it is the one to change.
    const none = e.args.findIndex((a, j) => j <= i && isBranch(j) && endsInNone(a));
    if (none >= 0) fail(e.args[none]!.span, onlyNumbers(show(store, none === i ? result : w.t)));
    else fail(e.args[i]!.span, `the branches of if must have the same type: this branch ${why}`);
  });
  return { t: result ?? NUM, e: { ...e, args } };
}
