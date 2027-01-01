/** Suggests the field that a misspelled field name of a record was meant to be. */

/** How many letters to add, drop or change to turn `a` into `b`; 3 stands for more than two when the lengths already differ by more. */
export function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length]!;
}

/** `; did you mean "total"?` when one of `fields` is at most two letters away from `name` (the closest, then the first), otherwise ";". */
export function fieldHint(fields: Iterable<string>, name: string): string {
  const close = [...fields].filter(f => distance(f, name) <= 2).sort((a, b) => distance(a, name) - distance(b, name))[0];
  return close ? `; did you mean "${close}"?` : ';';
}
