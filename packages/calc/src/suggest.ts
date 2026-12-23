import { ARRAY_FUNCTIONS, BUILTINS } from './builtins.js';
import { distance } from './records.js';

/** The most distinct unknown names per document that get a hint, so a document of typos stays cheap. */
const MAX_HINTS = 100;
/** Longer names get no hint; comparing them would cost more than the hint is worth. */
const MAX_NAME = 40;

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
  const key = call ? `${name}()` : name;
  const before = hints.get(key);
  if (before !== undefined) return before;
  if (hints.size >= MAX_HINTS) return '';
  const most = name.length < 3 ? 0 : name.length < 5 ? 1 : 2;
  const lower = name.toLowerCase();
  let best: string | undefined, off = most + 1;
  const consider = (candidate: string): void => {
    // A name with a NUL is private to the parser.
    if (off === 0 || candidate.length > MAX_NAME || candidate.includes('\0')) return;
    const d = candidate.toLowerCase() === lower ? 0 : Math.abs(candidate.length - name.length) <= most ? distance(candidate, name) : off;
    if (d < off) { best = candidate; off = d; }
  };
  for (const [candidate, info] of known.entries()) if (typeof info === 'string' || (info.kind === 'function') === call) consider(candidate);
  if (call) for (const candidate of [...Object.keys(BUILTINS), ...Object.keys(ARRAY_FUNCTIONS)]) consider(candidate);
  const hint = best === undefined ? '' : `; did you mean "${best}"?`;
  hints.set(key, hint);
  return hint;
}
