import { ARRAY_FUNCTIONS, BUILTINS } from './builtins.js';

/** The most distinct unknown names compared per set of names, so a document of typos stays cheap. */
const MAX_LOOKUPS = 50;
/** Longer names get no hint; comparing them would cost more than the hint is worth. */
const MAX_NAME = 32;

/**
 * How many letters to add, drop or change to turn `a` into `b`, or `most + 1` when it is more than `most`. Only the
 * cells within `most` of the diagonal can matter, so a pair costs a few steps per letter.
 */
function edits(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  // A shared start or end changes nothing, and is most of what similar names have.
  let from = 0, end = 0;
  while (from < a.length && a[from] === b[from]) from++;
  while (end < Math.min(a.length, b.length) - from && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  a = a.slice(from, a.length - end);
  b = b.slice(from, b.length - end);
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = new Array<number>(b.length + 1).fill(most + 1);
    let least = next[0] = i;
    for (let j = Math.max(1, i - most); j <= Math.min(b.length, i + most); j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      least = Math.min(least, next[j]!);
    }
    if (least > most) return most + 1;
    row = next;
  }
  return Math.min(row[b.length]!, most + 1);
}

const given = new WeakMap<object, Map<string, string>>();

/**
 * `; did you mean "total"?` for an unknown name, or '' when no known name is close (#613): the same name in another
 * case, one letter off, or two off from five letters up. The closest wins, then the first listed. A name of one or
 * two letters is close to everything, so only its other case counts. In a document's names, a function is suggested
 * only for a call, with the built-in functions after the document's own, and anything else only for a value.
 */
export function suggestion(name: string, known: ReadonlyMap<string, { kind: string }> | ReadonlySet<string>, call = false): string {
  if (name.length > MAX_NAME) return '';
  let hints = given.get(known);
  if (!hints) given.set(known, hints = new Map());
  // The set can still grow while the document is read, so a hint holds for the names it was made from.
  const key = `${known.size} ${call ? 'call ' : ''}${name}`;
  const before = hints.get(key);
  if (before !== undefined) return before;
  if (hints.size >= MAX_LOOKUPS) return '';
  const most = name.length < 3 ? 0 : name.length < 5 ? 1 : 2;
  const lower = name.toLowerCase();
  let best: string | undefined, off = most + 1;
  const consider = (candidate: string): void => {
    // A name with a NUL or a colon (`loan::rate`) is private to the parser; an author can't write it.
    if (off === 0 || candidate.length > MAX_NAME || /[\0:]/.test(candidate)) return;
    const d = candidate.toLowerCase() === lower ? 0 : edits(candidate, name, most);
    if (d < off) { best = candidate; off = d; }
  };
  for (const [candidate, info] of known.entries()) if (typeof info === 'string' || (info.kind === 'function') === call) consider(candidate);
  if (call) for (const candidate of [...Object.keys(BUILTINS), ...Object.keys(ARRAY_FUNCTIONS)]) consider(candidate);
  const hint = best === undefined ? '' : `; did you mean "${best}"?`;
  hints.set(key, hint);
  return hint;
}
