/**
 * Whether simplifying an expression only copied it. Other arrays and functions that it reads must be the same objects:
 * they can read others in turn, as many as the document has. `name`: the property that has this part of the expression.
 */
export function unchanged(before: unknown, after: unknown, name?: string): boolean {
  if (before === after) return true;
  if (name === 'target' || typeof before !== 'object' || typeof after !== 'object' || !before || !after) return false;
  const parts = Object.entries(before), same = new Map(Object.entries(after));
  if (name === 'cell') return parts.every(([part, value]) => same.get(part) === value);
  return parts.length === same.size && parts.every(([part, value]) => unchanged(value, same.get(part), part));
}
