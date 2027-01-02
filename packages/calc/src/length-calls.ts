import { MAX_ARRAY_LENGTH } from './builtins.js';
import { callName } from './internal-names.js';
import { needsElement } from './length-checks.js';
import { disjoint, EMPTY, followed, union } from './length-deps.js';
import type { Rule } from './length-rule.js';
import { deeper, Env } from './length-scope.js';
import { num, str, type Num, type Value } from './length-values.js';
import type { Work } from './length-work.js';
import type { Expr } from './types.js';

/** Calls in the length analysis: a document function's body with the values of its arguments, `range`, `len` and the other built-ins. */
export const analyseCall: Rule<'call'> = (e, at, { value, nesting, work, checks }) => {
  const inside = deeper(at), fn = e.target;
  if (fn) {
    if (at.fns.has(fn.name)) return undefined;
    const env = Env.of(fn.binders.map((p, i) => [p, nesting.lazy(e.args[i]!, inside)]), work);
    return value(fn.body, { ...inside, env, site: { span: at.site?.span ?? e.span, fn: fn.name, callee: callName(e) }, fns: new Set([...at.fns, fn.name]) });
  }
  const args: (Value | undefined)[] = [];
  for (const arg of e.args) args.push(value(arg, inside));
  const a = args[0], b = args[1];
  if (args.length === 1 && needsElement(e.fn) && a?.k === 'arr' && a.len) checks.empty(e, a.len, inside);
  switch (e.fn) {
    case 'range': return a?.k === 'num' && b?.k === 'num' ? rangeBetween(a, b, wholeOffset(e.args[0]!, e.args[1]!, a), work) : undefined;
    case 'len': return lengthOfValue(a);
    case 'isNone': case 'all': case 'any': return num(0, 1, { int: true });
    // Text of a number (#551) always fits a string; a join can be too long.
    case 'text': return str(a?.k === 'num' && a.safe);
    case 'join': return str(false);
    default: return args.length && args.every(x => x?.k === 'num') ? ofNumbers(e.fn, args as Num[], work) : undefined;
  }
};

/** `range(a, b)`: b - a + 1 elements (none when b < a). Past MAX_ARRAY_LENGTH it is an error. `offset`: what b - a is known to be. */
function rangeBetween(a: Num, b: Num, offset: number | undefined, work: Work): Value | undefined {
  const distance = offset !== undefined ? { lo: offset, hi: offset, exact: true }
    : { lo: b.lo - a.hi, hi: b.hi - a.lo, exact: a.exact && b.exact && disjoint(a.deps, b.deps) };
  if (!Number.isFinite(distance.lo) || !Number.isFinite(distance.hi)) return undefined;
  const clamp = (n: number): number => Math.min(MAX_ARRAY_LENGTH, Math.max(0, Math.floor(n) + 1));
  const deps = union(a.deps, b.deps, work), exact = a.exact && b.exact;
  const len = { min: clamp(Math.ceil(distance.lo)), max: clamp(distance.hi), exact: distance.exact && exact, deps };
  return { k: 'arr', len, elem: num(a.lo, b.hi, { int: true, exact: exact && len.min >= 1, deps, safe: true }),
    safe: a.safe && b.safe && a.int && b.int && Math.max(0, Math.floor(distance.hi) + 1) <= MAX_ARRAY_LENGTH };
}
/**
 * n for the ends x and x + n. Only a direct integer offset on the same range endpoint is cancelled. Successful
 * range endpoints are whole numbers. General affine cancellation is unsound
 * for IEEE doubles, e.g. (x + 0.2) - x can differ from 0.2.
 */
function wholeOffset(start: Expr, end: Expr, x: Num): number | undefined {
  if (start.kind !== 'ref' || end.kind !== 'bin' || (end.op !== '+' && end.op !== '-')
    || end.left.kind !== 'ref' || end.left.name !== start.name || end.right.kind !== 'num' || !Number.isSafeInteger(end.right.value)) return undefined;
  const n = end.right.value;
  return Math.max(Math.abs(x.lo), Math.abs(x.hi)) + Math.abs(n) <= Number.MAX_SAFE_INTEGER ? (end.op === '+' ? n : -n) : undefined;
}

/** `len(xs)`. */
function lengthOfValue(xs: Value | undefined): Num {
  const safe = xs?.k === 'arr' && xs.safe;
  if (xs?.k !== 'arr' || !xs.len) return num(0, MAX_ARRAY_LENGTH, { int: true, safe });
  const { min, max, exact, deps } = xs.len;
  return num(min, max, { int: true, exact, deps, safe });
}

/** A built-in function of numbers. */
function ofNumbers(fn: string, xs: readonly Num[], work: Work): Num | undefined {
  const deps = xs.reduce((d, x) => union(d, x.deps, work), EMPTY);
  const safe = xs.every(x => x.safe);
  const independent = xs.every(x => x.exact) && xs.reduce((n, x) => n + followed(x.deps), 0) === followed(deps);
  switch (fn) {
    case 'min': case 'max': {
      if (xs.length < 2) return undefined;
      const pick = Math[fn];
      return num(pick(...xs.map(x => x.lo)), pick(...xs.map(x => x.hi)), { int: xs.every(x => x.int), exact: independent, deps, safe });
    }
    case 'floor': case 'ceil': case 'round': {
      const x = xs[0]!, rounded = Math[fn];
      return xs.length === 1 ? num(rounded(x.lo), rounded(x.hi), { int: true, exact: x.exact, deps, safe }) : undefined;
    }
    default: return undefined;
  }
}
