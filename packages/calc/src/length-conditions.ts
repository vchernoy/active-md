import { MAX_ARRAY_LENGTH } from './builtins.js';
import { EMPTY, MAYBE_NEVER, namesIn, SOMETIMES, type Deps } from './length-deps.js';
import type { Analysis } from './length-rule.js';
import { Env, narrowedName, type Place } from './length-scope.js';
import { isPoint, known, type Arr, type Len, type Value } from './length-values.js';
import type { Work } from './length-work.js';
import type { Expr, ExprOf } from './types.js';

/** What a condition says of the expressions that run only when it is true, or only when it is false. */

/** What a condition reads, for guards: the inputs its value `v` depends on and the names in it. */
export function guardsOf(c: Expr, v: Value | undefined, work: Work): Deps {
  const out = namesIn(c, work).add(SOMETIMES);
  // A condition with one value lets the expression run always, or never.
  if (!isPoint(v)) out.add(MAYBE_NEVER);
  if (v?.k === 'num') { work.names(v.deps.size); for (const d of v.deps) out.add(d); }
  return out;
}

/** The place where `c` is `truth`: lengths narrowed by `len(xs)` tests; null when that can't happen. */
export function narrow(c: Expr, truth: boolean, at: Place, cx: Analysis): Place | null {
  if (c.kind === 'not') return narrow(c.arg, !truth, at, cx);
  if (c.kind === 'bin' && (c.op === 'and' || c.op === 'or')) {
    if ((c.op === 'and') !== truth) return at;
    const left = narrow(c.left, truth, at, cx);
    return left && narrow(c.right, truth, left, cx);
  }
  const test = lengthTest(c);
  if (!test) return at;
  const k = cx.value(test.other, at);
  if (!isPoint(k)) return at;
  const { array } = test, xs = cx.value(array, at);
  const current = xs?.k === 'arr' ? xs : undefined;
  const len: Len = current?.len ?? { min: 0, max: MAX_ARRAY_LENGTH, exact: false, deps: EMPTY };
  const { min, max } = lengthsThat(truth ? test.op : NEGATED[test.op], k.lo, len);
  if (min > max) return null;
  const narrowed: Arr = { k: 'arr', len: { min, max, exact: false, deps: len.deps, ...(len.loose ? { loose: true } : {}) },
    ...(current?.elem ? { elem: current.elem } : {}), safe: current?.safe ?? false };
  const name = array.kind === 'ref' && at.env.get(array.name, cx.work) ? array.name : narrowedName(array.name);
  return { ...at, env: Env.of([[name, known(narrowed)]], cx.work, at.env) };
}

type Comparison = '>' | '>=' | '<' | '<=' | '==' | '!=';
const NEGATED: Readonly<Record<Comparison, Comparison>> = { '>': '<=', '>=': '<', '<': '>=', '<=': '>', '==': '!=', '!=': '==' };
const FLIPPED: Readonly<Record<Comparison, Comparison>> = { '>': '<', '>=': '<=', '<': '>', '<=': '>=', '==': '==', '!=': '!=' };
const isComparison = (op: string): op is Comparison => Object.hasOwn(NEGATED, op);

/** `c` as `len(xs) op other` for a name xs, when it compares the length of one, on either side. */
function lengthTest(c: Expr): { array: ExprOf<'ref' | 'arrayRef'>; op: Comparison; other: Expr } | undefined {
  if (c.kind !== 'bin' || !isComparison(c.op)) return undefined;
  const left = measuredArray(c.left);
  if (left) return { array: left, op: c.op, other: c.right };
  const right = measuredArray(c.right);
  return right && { array: right, op: FLIPPED[c.op], other: c.left };
}
/** The name whose length `e` is. */
function measuredArray(e: Expr): ExprOf<'ref' | 'arrayRef'> | undefined {
  if (e.kind !== 'call' || e.target || e.fn !== 'len' || e.args.length !== 1) return undefined;
  const of = e.args[0]!;
  return of.kind === 'ref' || of.kind === 'arrayRef' ? of : undefined;
}

/** The lengths of these for which `length op k` is true. None when `min` is above `max`. */
function lengthsThat(op: Comparison, k: number, { min, max }: Len): { min: number; max: number } {
  switch (op) {
    case '>': return { min: Math.max(min, Math.floor(k) + 1), max };
    case '>=': return { min: Math.max(min, Math.ceil(k)), max };
    case '<': return { min, max: Math.min(max, Math.ceil(k) - 1) };
    case '<=': return { min, max: Math.min(max, Math.floor(k)) };
    case '==': return Number.isInteger(k) ? { min: Math.max(min, k), max: Math.min(max, k) } : { min: 1, max: 0 };
    case '!=': return { min: k === min ? min + 1 : min, max: k === max ? max - 1 : max };
  }
}
