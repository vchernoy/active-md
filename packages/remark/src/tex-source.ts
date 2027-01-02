/**
 * One step through the source of a formula; the next one starts at `end`.
 * - `comment`: from a `%` to the end of the line, and `verbatim`: a `\verb` with its text. Both are literal text, to
 *   the end of the formula if nothing ends them.
 * - `command`: `text` is its name, without the backslash. An escaped character, such as `\{`, is a command too. A name
 *   ends before an `@`, which KaTeX takes as a letter: `\df@tag` gives `df`.
 * - `character`: `text` is any other character.
 */
export type TexPiece = { kind: 'comment' | 'verbatim' | 'command' | 'character'; text: string; end: number };

/** Reads the piece of a formula at `at`, which is where another one ends, or 0. */
export function readTex(tex: string, at: number): TexPiece {
  const char = tex[at]!;
  if (char === '%') {
    const end = tex.indexOf('\n', at);
    return { kind: 'comment', text: '', end: end < 0 ? tex.length : end };
  }
  if (char !== '\\') return { kind: 'character', text: char, end: at + 1 };
  const nameEnd = lettersEnd(tex, at + 1);
  const name = nameEnd > at + 1 ? tex.slice(at + 1, nameEnd) : tex[at + 1] ?? '';
  if (name === 'verb') return { kind: 'verbatim', text: '', end: verbatimEnd(tex, nameEnd) };
  return { kind: 'command', text: name, end: at + 1 + name.length };
}

/** Where the letters that start at `at` end. */
export function lettersEnd(tex: string, at: number): number {
  let end = at;
  while (end < tex.length && isLetter(tex.charCodeAt(end))) end++;
  return end;
}

const isLetter = (c: number): boolean => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);

/** Where a `\verb` ends whose name ends at `at`: after its second delimiter, which can be any character. */
function verbatimEnd(tex: string, at: number): number {
  const start = tex[at] === '*' ? at + 1 : at;
  const delimiter = tex[start];
  const close = delimiter === undefined ? -1 : tex.indexOf(delimiter, start + 1);
  return close < 0 ? tex.length : close + 1;
}
