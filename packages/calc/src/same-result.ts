import type { NameResult, ScalarResult } from './types.js';

export function sameScalar(a: ScalarResult | undefined, b: ScalarResult | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.kind === 'none' || b.kind === 'none') return a.kind === b.kind;
  if (a.kind === 'error') return b.kind === 'error' && a.message === b.message;
  return a.kind === b.kind && Object.is(a.value, b.value);
}

/**
 * Whether two results of `session.get` for an array name are the same (#413): equal items, compared
 * deeply (numbers, strings, records in written order, nested arrays), or errors with the same message
 * and position. Iterative, so a deeply nested value can't overflow the stack; the items are already
 * bounded by the array and host-result limits.
 */
export function sameArrayResult(a: NameResult, b: NameResult): boolean {
  if (a.kind === 'error' || b.kind === 'error') {
    if (a.kind !== 'error' || b.kind !== 'error' || a.message !== b.message) return false;
    const [x, y] = [a.span, b.span];
    return x === y || (!!x && !!y && x.block === y.block && x.start === y.start && x.end === y.end);
  }
  if (a.kind !== 'array' || b.kind !== 'array') return a === b;
  const stack: [unknown, unknown][] = [[a.items, b.items]];
  while (stack.length) {
    const [x, y] = stack.pop()!;
    if (Object.is(x, y)) continue;
    if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null) return false;
    if (Array.isArray(x) !== Array.isArray(y)) return false;
    if (Array.isArray(x)) {
      const ys = y as readonly unknown[];
      if (x.length !== ys.length) return false;
      for (let i = 0; i < x.length; i++) stack.push([x[i], ys[i]]);
      continue;
    }
    const kx = Object.keys(x), ky = Object.keys(y);
    if (kx.length !== ky.length) return false;
    for (let i = 0; i < kx.length; i++) {
      if (kx[i] !== ky[i]) return false;
      stack.push([(x as Record<string, unknown>)[kx[i]!], (y as Record<string, unknown>)[kx[i]!]]);
    }
  }
  return true;
}
