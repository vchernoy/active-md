import { isArray, type ArrayValue, type Value } from './values.js';

/** Counts unique elements and string bytes (UTF-16 * 2) in a plain (record-free) array DAG iteratively; returns undefined if any record is present or either limit is exceeded (#481). */
export function plainArraySize(v: Value, maxElements: number, maxBytes: number): { elements: number; bytes: number } | undefined {
  if (!isArray(v)) return undefined;
  let elements = 0;
  let bytes = 0;
  const seen = new Set<ArrayValue>([v]);
  const pending: ArrayValue[] = [v];
  while (pending.length) {
    const cur = pending.pop()!;
    elements += cur.items.length;
    if (elements > maxElements) return undefined;
    for (const item of cur.items) {
      if (typeof item === 'string') {
        bytes += item.length * 2;
        if (bytes > maxBytes) return undefined;
      } else if (item !== null && typeof item === 'object') {
        if (!isArray(item)) return undefined;
        if (!seen.has(item)) {
          seen.add(item);
          pending.push(item);
        }
      }
    }
  }
  return { elements, bytes };
}
