import { children } from './expr-children.js';
import type { Expr } from './types.js';

/**
 * A document array's expression and the arrays it reads, directly, through other arrays or in the
 * bodies of the functions it calls, each after the arrays its own expression reads, so `array` comes
 * last. Arrays `done` holds are skipped with everything they read. An array reads the one before
 * it through a reference that carries that array's whole expression, so a chain of arrays, each
 * built from the one before, nests one level per array: walking it by recursion overflowed the
 * stack on long chains. This walk keeps its own stack, and looks at a shared node once.
 */
function arraysRead(array: Expr, done: (array: Expr) => boolean): Expr[] {
  const order: Expr[] = [];
  const seen = new Set<Expr>([array]);
  // A node to look into, or an array whose expression has been looked into once it is popped.
  const stack: { e: Expr; exit?: true }[] = [{ e: array, exit: true }, { e: array }];
  const push = (x: Expr): void => { if (!seen.has(x)) { seen.add(x); stack.push({ e: x }); } };
  while (stack.length) {
    const top = stack.pop()!;
    if (top.exit) { order.push(top.e); continue; }
    const x = top.e;
    if (x.kind === 'arrayRef') {
      const read = x.cell.expr;
      if (read && !done(read) && !seen.has(read)) { seen.add(read); stack.push({ e: read, exit: true }, { e: read }); }
      continue;
    }
    if (x.kind === 'call' && x.target) push(x.target.body);
    for (const c of children(x)) push(c);
  }
  return order;
}

/**
 * A per-array result of a recursive pass, memoised by the array's expression (expression nodes never
 * change once built). The arrays an array reads are computed first, in the order arraysRead gives,
 * so the pass recurses into each array's own expression only, and finds the arrays below it in `memo`.
 */
export function byArray<T>(array: Expr, memo: WeakMap<Expr, T>, pass: (e: Expr) => T): T {
  const cached = memo.get(array);
  if (cached !== undefined) return cached;
  for (const x of arraysRead(array, a => memo.has(a))) if (!memo.has(x)) memo.set(x, pass(x));
  return memo.get(array)!;
}
