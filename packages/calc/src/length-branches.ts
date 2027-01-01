import { guardsOf, narrow } from './length-conditions.js';
import { eachOf, EMPTY, union, type Deps } from './length-deps.js';
import type { Analysis, Rule } from './length-rule.js';
import { deeper, type Place } from './length-scope.js';
import { disjointFrom, hull, isPoint, num, point, type Num, type Value } from './length-values.js';
import type { Work } from './length-work.js';
import type { ExprOf } from './types.js';

/** The expressions in which one part decides whether another runs: `if`, `and`, `or` and `??`. */

/**
 * `left ?? right`. A missing number (#547) is unknown, and so is all that can be missing: an interval is always of a
 * number that is there, so no length, index or constant is ever proven from a value that may be missing.
 */
export const analyseCoalesce: Rule<'coalesce'> = (e, at, { value, work }) => {
  const inside = deeper(at);
  const left = value(e.left, inside);
  // The right side runs only when the left is missing: what they both read guards its indexes.
  value(e.right, { ...inside, guards: union(union(at.guards, guardsOf(e.left, left, work), work), eachOf(undefined), work) });
  return left?.k === 'num' ? left : undefined;
};

/** `and` and `or`, with their sides at `at`. */
export function analyseLogical(e: ExprOf<'bin'>, at: Place, cx: Analysis): Value | undefined {
  const { value, work } = cx, and = e.op === 'and';
  /** The result when one side decides it: `0 and b` and `a and 0` are 0, `1 or b` and `a or 1` are 1. */
  const decided = point(and ? 0 : 1);
  const a = value(e.left, at);
  if (isPoint(a) && (a.lo === 0) === and) return { ...decided, safe: a.safe };
  // The right side runs only when the left is true (and) or false (or): narrow it, and it is guarded.
  const inner = narrow(e.left, and, { ...at, guards: union(at.guards, guardsOf(e.left, a, work), work) }, cx);
  if (!inner) return a?.k === 'num' ? { ...decided, safe: a.safe, deps: a.deps } : undefined;
  const b = value(e.right, inner);
  const deps = union(a?.k === 'num' ? a.deps : EMPTY, b?.k === 'num' ? b.deps : EMPTY, work);
  const safe = a?.k === 'num' && a.safe && b?.k === 'num' && b.safe;
  if (b?.k === 'num' && (and ? b.lo === 0 && b.hi === 0 : b.lo > 0 || b.hi < 0)) return { ...decided, safe, deps };
  if (isPoint(b) && isPoint(a)) return { ...point(Number(b.lo !== 0)), safe, deps };
  return num(0, 1, { int: true, deps, safe });
}

/** A branch that can run. `skip`: it leaves the element of a `for` out. */
type Branch = { readonly v: Value | undefined; readonly skip: boolean };
/** The conditions in front of the branches that can run. */
type Conditions = {
  /** Whether each has one value. */
  decided: boolean;
  /** Whether none can fail. */
  safe: boolean;
  /** What the undecided ones depend on. */
  deps: Deps;
  /** The value of an undecided one that is the only condition. */
  only?: Num;
};

export const analyseIf: Rule<'if'> = (e, at, cx) => {
  const { value, work } = cx;
  const taken: Branch[] = [], conditions: Conditions = { decided: true, safe: true, deps: EMPTY };
  /** Where the next condition, or the last branch, runs; null when it never does. */
  let rest: Place | null = deeper(at);
  for (let i = 0; i < e.args.length - 1 && rest; i += 2) {
    const condition = e.args[i]!, branch = e.args[i + 1]!, skip = branch.kind === 'skip';
    const c = value(condition, rest);
    if (c?.k !== 'num' || !c.safe) conditions.safe = false;
    const always = isPoint(c) ? c.lo : undefined;
    if (always === 0) continue;
    if (always !== undefined) {
      taken.push({ v: value(branch, rest), skip });
      rest = null;
      break;
    }
    conditions.decided = false;
    if (c?.k === 'num') {
      conditions.deps = union(conditions.deps, c.deps, work);
      if (e.args.length === 3) conditions.only = c;
    }
    const guards = union(rest.guards, guardsOf(condition, c, work), work);
    const yes = narrow(condition, true, { ...rest, guards }, cx);
    if (yes) taken.push({ v: value(branch, yes), skip });
    rest = narrow(condition, false, { ...rest, guards }, cx);
  }
  if (rest) {
    const last = e.args[e.args.length - 1]!;
    taken.push({ v: value(last, rest), skip: last.kind === 'skip' });
  }
  return joined(taken, conditions, work);
};

/** The value of an `if`: that of the branch that runs, or the union of those that can. */
function joined(taken: readonly Branch[], { decided, safe, deps, only }: Conditions, work: Work): Value | undefined {
  const values = taken.filter(t => !t.skip);
  if (!values.length) return undefined;
  let v = values[0]!.v;
  if (values.length > 1 || !decided) {
    // Both branches of `if c then a else b` are reached when c can be either (its ends are 0 and not 0, both reached).
    const twoWay = !!only && only.exact && (only.lo === 0 || only.hi === 0) && (only.lo !== 0 || only.hi !== 0) && taken.length === 2;
    for (let i = 1; i < values.length && v; i++) v = hull(v, values[i]!.v, work, twoWay && disjointFrom(v, values[i]!.v, deps), deps);
    // One branch left after a live condition: reached only for some inputs, so its ends may not be.
    if (values.length === 1) v = hull(v, v, work, false, deps);
  }
  return v && { ...v, safe: v.safe && safe };
}
