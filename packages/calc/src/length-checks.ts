import { children } from './expr-children.js';
import { disjoint, MAYBE_NEVER, namesIn, PICKED, SOMETIMES, union } from './length-deps.js';
import { alwaysOutside, canBeBeforeStart, canBeOutside, emptyArray, neverWhole } from './length-messages.js';
import type { LengthReports } from './length-reports.js';
import type { Analysis } from './length-rule.js';
import type { Place } from './length-scope.js';
import { isPoint, type Len, type Num } from './length-values.js';
import type { Work } from './length-work.js';
import type { Expr, ExprOf } from './types.js';

/** The checks that the length analysis makes where an array is used (CALC-NESTED "Checks"). */
export type LengthChecks = {
  /** `xs[i]`: an error when it is always outside, a warning when it can be. Returns whether it is always inside. */
  index(e: ExprOf<'index'>, len: Len, i: Num, at: Place): boolean;
  /**
   * `mean`, `min` and `max` of one array fail when it is empty (#547): a warning when it always is, or can be.
   * Never an error, since the page still works for other inputs. Nothing is said under any condition, nor in a
   * loop's body, which may not run for an empty array: whether those are guards can't always be told.
   */
  empty(e: ExprOf<'call'>, len: Len, at: Place): void;
};

/** `which`: of indexes, or also of `mean`, `min` and `max` of an empty array (#547); without it, nothing is reported. */
export function createChecks(which: 'indexes' | 'all' | undefined, reports: LengthReports, value: Analysis['value'], work: Work): LengthChecks {
  /** For `xs[len(xs) - k]` with a whole constant k ≥ 1 and the same array name on both sides: k. */
  function fromEnd({ of, index }: ExprOf<'index'>, at: Place): number | undefined {
    if (index.kind !== 'bin' || index.op !== '-' || index.left.kind !== 'call' || index.left.target || index.left.fn !== 'len' || index.left.args.length !== 1) return undefined;
    const measured = nameOf(index.left.args[0]!);
    if (measured === undefined || measured !== nameOf(of)) return undefined;
    const k = value(index.right, at);
    return isPoint(k) && Number.isInteger(k.lo) && k.lo >= 1 ? k.lo : undefined;
  }

  /** Why an index that is not always inside can be outside. Nothing when a guard could prevent it. */
  function possibleProblem(e: ExprOf<'index'>, len: Len, i: Num, at: Place): string | undefined {
    if (!len.exact) return undefined;
    if (fromEnd(e, at) !== undefined) {
      // The index follows the length, so it is outside exactly when xs has fewer than k elements.
      // Asked a second time, and its visits count again: with one, the budget of some documents would reach further.
      const k = fromEnd(e, at)!;
      return len.min < k && disjoint(union(len.deps, namesIn(e.of, work), work), at.guards) ? canBeBeforeStart(e, len, k) : undefined;
    }
    if (!i.exact || !disjoint(i.deps, len.deps)) return undefined;
    const touched = union(union(i.deps, len.deps, work), union(namesIn(e.index, work), namesIn(e.of, work), work), work);
    return disjoint(touched, at.guards) ? canBeOutside(e, len, i) : undefined;
  }

  return {
    index(e, len, i, at) {
      const inside = i.lo >= 0 && i.hi <= len.min - 1;
      if (!which || len.loose) return inside;
      const always = i.lo === i.hi && !Number.isInteger(i.lo) ? neverWhole(e, i.lo)
        : i.hi < 0 || i.lo > len.max - 1 ? alwaysOutside(e, len, i) : undefined;
      const message = always ?? (inside ? undefined : possibleProblem(e, len, i, at));
      if (message) reports.add('index', always && !at.guards.has(MAYBE_NEVER) ? 'error' : 'warning', message, e.index.span, at);
      return inside;
    },
    empty(e, len, at) {
      if (which !== 'all' || len.loose || len.deps.has(PICKED) || len.min > 0 || at.guards.has(SOMETIMES)) return;
      const always = len.max === 0;
      if (always || len.exact) reports.add('empty', 'warning', emptyArray(e, always), e.span, at);
    },
  };
}
/** The name that an author gave to what `e` reads. */
const nameOf = (e: Expr): string | undefined => ((e.kind === 'ref' || e.kind === 'arrayRef') && !e.name.startsWith('#') ? e.name : undefined);

/** The built-ins that fail for an empty array (`sum` of one is 0). */
export const needsElement = (fn: string): boolean => fn === 'mean' || fn === 'min' || fn === 'max';

/** Whether an expression (or a function it calls) indexes an array. */
export const hasIndex = finder(() => false);
/** The same, or takes the `mean`, `min` or `max` of an array: only then are there checks to make. */
export const hasCheck = finder(e => e.args.length === 1 && needsElement(e.fn));

function finder(builtin: (e: ExprOf<'call'>) => boolean): (e: Expr, depth?: number) => boolean {
  const known = new WeakMap<Expr, boolean>();
  return function find(e: Expr, depth = 0): boolean {
    const cached = known.get(e);
    if (cached !== undefined) return cached;
    if (depth > 200) return true;
    const inside = (x: Expr): boolean => find(x, depth + 1);
    const found = e.kind === 'index' || (e.kind === 'arrayRef' ? !!e.cell.expr && inside(e.cell.expr)
      : (e.kind === 'call' && (e.target ? inside(e.target.body) : builtin(e))) || children(e).some(inside));
    known.set(e, found);
    return found;
  };
}
