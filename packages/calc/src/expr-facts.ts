import type { Expr } from './types.js';

/** What the source of an expression shows without resolving it: how to name it, where its value comes from, how long an array is. */

/** Prefix of the locals that keep a literal's unread fields for checking (#298): no user name can start with it. */
export const UNREAD = '#';

/** "a.b.c" for a name or a chain of field accesses on a name, `f(…)` for a call, otherwise undefined. */
export function describe(e: Expr): string | undefined {
  if (e.kind === 'ref') return e.name.startsWith(UNREAD) ? undefined : e.name; // a hidden local (#357) has no name to show
  if (e.kind === 'field') { const base = describe(e.of); return base && !base.endsWith(')') ? `${base}.${e.name}` : undefined; }
  if (e.kind === 'call') return `${e.fn}(…)`;
  return undefined;
}

/** Whether the value of `e` can come from an expression `is` accepts: `e` itself, a block's result or a branch of an `if`. */
function endsIn(e: Expr, is: (e: Expr) => boolean): boolean {
  return is(e) || (e.kind === 'block' && endsIn(e.result, is))
    || (e.kind === 'if' && e.args.some((a, i) => (i % 2 === 1 || i === e.args.length - 1) && endsIn(a, is)));
}
/** Whether `e` is `none` where its value comes from (#547). */
export const endsInNone = (e: Expr): boolean => endsIn(e, x => x.kind === 'none');
/** Whether a `for` body can leave its element out (#396): a skip in a tail position. */
const hasSkip = (e: Expr): boolean => endsIn(e, x => x.kind === 'skip');

/** The elements of an array literal, unless some of them can be left out. */
const fixedItems = (e: Extract<Expr, { kind: 'array' }>): readonly Expr[] | undefined =>
  (e.items.some(i => i.kind === 'skip' || i.kind === 'if') ? undefined : e.items);

/**
 * The length of an array known from its text (#507): a literal without left-out elements, a `for`
 * without a filter over one, or a document array that is one. Used to warn that `==` is always 0.
 */
export function literalLength(e: Expr, lengths?: (name: string) => number | undefined, depth = 0): number | undefined {
  if (depth > 64) return undefined;
  if (e.kind === 'array') return fixedItems(e)?.length;
  if (e.kind === 'for' && !e.filter && !hasSkip(e.body)) return literalLength(e.source, lengths, depth + 1);
  if (e.kind === 'arrayRef' && e.cell.expr) return literalLength(e.cell.expr, lengths, depth + 1);
  if (e.kind === 'arrayRef' || e.kind === 'ref') return lengths?.(e.name);
  return undefined;
}
/** The elements of an array known from its text (milestone 4c): a literal without left-out elements, or a document array that is one. */
export function literalItems(e: Expr, depth = 0): readonly Expr[] | undefined {
  if (depth > 64) return undefined;
  if (e.kind === 'array') return fixedItems(e);
  if (e.kind === 'arrayRef' && e.cell.expr) return literalItems(e.cell.expr, depth + 1);
  return undefined;
}
