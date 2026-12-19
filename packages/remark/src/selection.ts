import type { ArrayNormalizer } from '@vchernoy/calc';

function selection<T extends number | string>(items: T[], compare?: (a: T, b: T) => number) {
  const seen = new Set<T>();
  for (const [index, value] of items.entries()) {
    if (seen.has(value)) return { index, message: typeof value === 'string'
      ? 'the same string is chosen more than once' : `${value} is chosen more than once` };
    seen.add(value);
  }
  items.sort(compare);
  return undefined;
}

/** Option order is visual. Use numeric or locale-independent UTF-16 order for the stored set. */
export const normalizeSelection: ArrayNormalizer = Object.assign(
  (items: number[]) => selection(items, (a, b) => a - b),
  { strings: (items: string[]) => selection(items) },
);
