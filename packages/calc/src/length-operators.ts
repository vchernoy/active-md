import { analyseLogical } from './length-branches.js';
import { disjoint, union } from './length-deps.js';
import type { Rule } from './length-rule.js';
import { deeper } from './length-scope.js';
import { isPoint, num, point, type Num } from './length-values.js';
import type { Work } from './length-work.js';
import type { ExprOf } from './types.js';

/** Interval arithmetic and comparisons. */

type Operator = ExprOf<'bin'>['op'];
/** Arithmetic past this could overflow to a non-finite number, an evaluation error. */
const SAFE_MAGNITUDE = 1e300;
/** A comparison nothing is known of. */
const UNDECIDED: Num = num(0, 1, { int: true });

export const analyseNegative: Rule<'neg'> = (e, at, { value }) => {
  const a = value(e.arg, deeper(at));
  return a?.k === 'num' ? num(-a.hi, -a.lo, { int: a.int, exact: a.exact, deps: a.deps, safe: a.safe }) : undefined;
};

export const analyseNot: Rule<'not'> = (e, at, { value }) => {
  const a = value(e.arg, deeper(at));
  if (a?.k !== 'num') return undefined;
  const { deps, safe } = a;
  if (a.lo > 0 || a.hi < 0) return { ...point(0), safe, deps };
  if (a.lo === 0 && a.hi === 0) return { ...point(1), safe, deps };
  return num(0, 1, { int: true, exact: a.exact && (a.lo === 0 || a.hi === 0), deps, safe });
};

export const analyseBinary: Rule<'bin'> = (e, at, cx) => {
  const inside = deeper(at), { op } = e;
  if (op === 'and' || op === 'or') return analyseLogical(e, inside, cx);
  const a = cx.value(e.left, inside), b = cx.value(e.right, inside);
  switch (op) {
    case 'in': return UNDECIDED;
    case '>': case '>=': case '<': case '<=': case '==': case '!=': return a?.k === 'num' && b?.k === 'num' ? comparison(op, a, b, cx.work) : UNDECIDED;
    default: return a?.k === 'num' && b?.k === 'num' ? arithmetic(op, a, b, cx.work) : undefined;
  }
};

export function comparison(op: '>' | '>=' | '<' | '<=' | '==' | '!=', a: Num, b: Num, work: Work): Num {
  const deps = union(a.deps, b.deps, work), safe = a.safe && b.safe;
  const decided = decide(op, a, b);
  if (decided !== undefined) return { ...point(Number(decided)), safe, deps };
  // Both results are reached when the sides are independent and their ends are reached.
  return num(0, 1, { int: true, exact: a.exact && b.exact && disjoint(a.deps, b.deps) && (op !== '==' && op !== '!='), deps, safe });
}
/** Whether a comparison of any two values in these intervals holds; undefined when that depends on the values. */
function decide(op: Operator, a: Num, b: Num): boolean | undefined {
  const apart = a.hi < b.lo || a.lo > b.hi;
  const same = isPoint(a) && isPoint(b) && a.lo === b.lo;
  switch (op) {
    case '>': return a.lo > b.hi ? true : a.hi <= b.lo ? false : undefined;
    case '>=': return a.lo >= b.hi ? true : a.hi < b.lo ? false : undefined;
    case '<': return a.hi < b.lo ? true : a.lo >= b.hi ? false : undefined;
    case '<=': return a.hi <= b.lo ? true : a.lo > b.hi ? false : undefined;
    case '==': return apart ? false : same ? true : undefined;
    case '!=': return apart ? true : same ? false : undefined;
    default: return undefined;
  }
}

/** Sums, differences and products; nothing for the other operators. */
export function arithmetic(op: Operator, a: Num, b: Num, work: Work): Num | undefined {
  const deps = union(a.deps, b.deps, work);
  let lo: number, hi: number;
  switch (op) {
    case '+': lo = a.lo + b.lo; hi = a.hi + b.hi; break;
    case '-': lo = a.lo - b.hi; hi = a.hi - b.lo; break;
    case '*': {
      const ends = [a.lo * b.lo, a.lo * b.hi, a.hi * b.lo, a.hi * b.hi];
      lo = Math.min(...ends); hi = Math.max(...ends);
      break;
    }
    default: return undefined;
  }
  if (Number.isNaN(lo) || Number.isNaN(hi)) return undefined;
  const bounded = Number.isFinite(lo) && Number.isFinite(hi) && Math.max(Math.abs(lo), Math.abs(hi)) < SAFE_MAGNITUDE;
  return num(lo, hi, { int: a.int && b.int, exact: a.exact && b.exact && disjoint(a.deps, b.deps), deps, safe: a.safe && b.safe && bounded });
}
