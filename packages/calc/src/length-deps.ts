import { children } from './expr-children.js';
import { MAX_DEPTH, type Work } from './length-work.js';
import type { Expr } from './types.js';

/**
 * What the length analysis knows of how things are related, as sets of names: the inputs a value depends on, what the
 * conditions an expression is under read (its guards), and the names in an expression. Things whose sets have
 * nothing in common are independent.
 */
export type Deps = ReadonlySet<string>;

export const EMPTY: Deps = new Set();
/** In guards: the expression runs only sometimes (under a condition, or once for each element), whatever decides it. */
export const SOMETIMES = '?';
/** In guards: the expression may never run at all, for any input. A problem in it is a warning, never an error (#663). */
export const MAYBE_NEVER = '?!';
/**
 * In what a value depends on: it is from an element read by an index. Its interval covers every element, and which one it
 * is isn't followed, so `[0, 12][k]` may never be 0 here. Two such values are not related by it (`disjoint`).
 */
export const PICKED = '[]';

export function union(a: Deps, b: Deps, work: Work): Deps {
  if (!a.size || a === b) return b;
  if (!b.size) return a;
  work.names(a.size + b.size);
  return new Set([...a, ...b]);
}
/** How many dependencies are followed: all but PICKED, as in `disjoint`. */
export const followed = (deps: Deps): number => deps.size - Number(deps.has(PICKED));
export const disjoint = (a: Deps, b: Deps): boolean => { for (const x of a) if (x !== PICKED && b.has(x)) return false; return true; };

/** The guards of a body that runs once for each element of an array with these lengths, or for each call. */
export const eachOf = (len: { readonly min: number } | undefined): Deps => new Set(len && len.min > 0 ? [SOMETIMES] : [SOMETIMES, MAYBE_NEVER]);

/** Names an expression reads (an over-approximation: locals are not told apart). */
export function namesIn(e: Expr, work: Work, out: Set<string> = new Set(), depth = 0): Set<string> {
  if (depth > MAX_DEPTH) return out;
  work.entries(1);
  if (e.kind === 'ref' || e.kind === 'arrayRef') out.add(e.name);
  else if (e.kind === 'call' && e.fn === 'len') out.add('len()');
  for (const inside of children(e)) namesIn(inside, work, out, depth + 1);
  return out;
}
