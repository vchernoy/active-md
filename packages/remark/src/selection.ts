import type { ArrayNormalizer } from '@vchernoy/calc';

/** Checkbox groups and multiple selects store a set independently of option display order. */
export const normalizeSelection: ArrayNormalizer = items => {
  const seen = new Set<number>();
  for (const [index, value] of items.entries()) {
    if (seen.has(value)) return { index, message: `${value} is chosen more than once` };
    seen.add(value);
  }
  items.sort((a, b) => a - b);
  return undefined;
};
