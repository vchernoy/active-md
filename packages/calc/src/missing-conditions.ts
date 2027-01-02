import type { Analysis } from './missing-rule.js';
import { inside, type Place } from './missing-scope.js';
import type { Expr } from './types.js';

/** What a condition rules out: the place where `c` is `truth`. After `not isNone(x)`, x is present. x is a name, or a field read from one. */
export function narrow(c: Expr, truth: boolean, at: Place, cx: Pick<Analysis, 'steps' | 'names' | 'values'>): Place {
  cx.steps.take();
  if (c.kind === 'not') return narrow(c.arg, !truth, at, cx);
  // Both sides are known only when `and` is true, and when `or` is false.
  if (c.kind === 'bin' && (c.op === 'and' || c.op === 'or')) return (c.op === 'and') === truth ? narrow(c.right, truth, narrow(c.left, truth, at, cx), cx) : at;
  if (truth || c.kind !== 'call' || c.target || c.fn !== 'isNone' || c.args.length !== 1) return at;
  const path: string[] = [];
  let of = c.args[0]!;
  for (; of.kind === 'field'; of = of.of) path.unshift(of.name);
  if (of.kind !== 'ref') return at;
  const before = cx.names.read(of.name, at), after = cx.values.without(before, path);
  return after === before ? at : inside(at, new Map([[of.name, after]]));
}
