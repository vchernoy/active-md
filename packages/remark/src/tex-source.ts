/**
 * One step through the source of a formula; the next one starts at `end`.
 * - `comment`: from a `%` to the end of the line, and `verbatim`: a `\verb` with its text. Both are literal text, and
 *   only where KaTeX reads them so too: what is skipped here is never checked. A `%` with an accent is a character, and
 *   a `\verb` that doesn't close on its line is a command.
 * - `command`: `text` is its name, without the backslash. An escaped character, such as `\{`, is a command too. A name
 *   ends before an `@`, which KaTeX takes as a letter: `\df@tag` gives `df`.
 * - `character`: `text` is any other character.
 */
export type TexPiece = { kind: 'comment' | 'verbatim' | 'command' | 'character'; text: string; end: number };

/** Reads the piece of a formula at `at`, which is where another one ends, or 0. */
export function readTex(tex: string, at: number): TexPiece {
  const char = tex[at]!;
  if (char === '%' && !isAccent(tex.charCodeAt(at + 1))) {
    const end = tex.indexOf('\n', at);
    return { kind: 'comment', text: '', end: end < 0 ? tex.length : end };
  }
  if (char !== '\\') return { kind: 'character', text: char, end: at + 1 };
  const nameEnd = lettersEnd(tex, at + 1);
  const name = nameEnd > at + 1 ? tex.slice(at + 1, nameEnd) : tex[at + 1] ?? '';
  if (name === 'verb') {
    const end = verbatimEnd(tex, nameEnd);
    if (end !== undefined) return { kind: 'verbatim', text: '', end };
  }
  return { kind: 'command', text: name, end: at + 1 + name.length };
}

/** Where the letters that start at `at` end. */
export function lettersEnd(tex: string, at: number): number {
  let end = at;
  while (end < tex.length && isLetter(tex.charCodeAt(end))) end++;
  return end;
}

const isLetter = (c: number): boolean => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);

/** A combining mark, which KaTeX reads together with the character before it. */
const isAccent = (c: number): boolean => c >= 0x300 && c <= 0x36f;

/**
 * Where a `\verb` ends whose name ends at `at`: after its text between two equal characters, as in KaTeX's lexer.
 * There the character can also be a line break; here a `\verb` never goes past its line, so that whatever one line
 * hides, the next one is read.
 */
function verbatimEnd(tex: string, at: number): number | undefined {
  const start = tex[at] === '*' ? at + 1 : at;
  const delimiter = tex[start];
  if (delimiter === undefined || delimiter === '\n') return undefined;
  const close = tex.indexOf(delimiter, start + 1);
  if (close < 0) return undefined;
  const text = tex.slice(start + 1, close);
  return LINE_BREAKS.some(char => text.includes(char)) ? undefined : close + 1;
}

/** What `.` doesn't match in KaTeX's pattern. */
const LINE_BREAKS = ['\n', '\r', '\u2028', '\u2029'];
