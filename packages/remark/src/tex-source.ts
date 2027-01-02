/**
 * One step through the source of a formula; the next one starts at `end`.
 * - `comment`: from a `%` to the end of the line, and `verbatim`: a `\verb` with its text. Both are literal text, and
 *   only where KaTeX reads them so too: what is skipped here is never checked. A `%` with an accent is a character, as
 *   is one after a command such as `\url`, and a `\verb` that doesn't close on its line is a command.
 * - `command`: `text` is its name, without the backslash. An escaped character, such as `\{`, is a command too. A name
 *   ends before an `@`, which KaTeX takes as a letter: `\df@tag` gives `df`.
 * - `character`: `text` is any other character.
 */
export type TexPiece = { kind: 'comment' | 'verbatim' | 'command' | 'character'; text: string; end: number };

/** Commands with an argument in which KaTeX reads `%` as a character, such as `\url{a%20b}`. */
const PERCENT_IS_TEXT: ReadonlySet<string> = new Set(['url', 'href', 'includegraphics', 'htmlClass', 'htmlId', 'htmlStyle', 'htmlData']);

/**
 * Reads the pieces of a formula. Ask from left to right for the piece at `at`, which is where another one ends, or 0: so
 * all of them together take linear time. After a {@link PERCENT_IS_TEXT} command every `%` is a character. Which ones are
 * in fact depends on what KaTeX does with the arguments, and a command after the others must not be missed. So after such
 * a `%` the rest of its line can be a comment all the same, and after a `\verb` that is read as a command the next line
 * can be literal: see {@link isDoubtful}.
 */
export function texReader(tex: string): (at: number) => TexPiece {
  const lastPlace = lastOnLine(tex);
  let comments = true;
  return at => {
    const piece = readPiece(tex, at, comments, lastPlace);
    if (piece.kind === 'command' && PERCENT_IS_TEXT.has(piece.text)) comments = false;
    return piece;
  };
}

/**
 * Whether KaTeX may take what follows a piece for literal text although it is read as usual here: the rest of the line
 * after a `%`, and the next line after a `\verb`. What comes later must be right in both cases.
 */
export const isDoubtful = (piece: TexPiece): boolean => (piece.kind === 'character' && piece.text === '%') || isOpenVerb(piece);

/** Whether a piece is a `\verb` that is read as a command. */
export const isOpenVerb = ({ kind, text }: TexPiece): boolean => kind === 'command' && text === 'verb';

/** Whether a piece ends a line, which a backslash right before the line feed does too. */
export const endsLine = ({ text }: TexPiece): boolean => text === '\n';

function readPiece(tex: string, at: number, comments: boolean, lastPlace: ReturnType<typeof lastOnLine>): TexPiece {
  const char = tex[at]!;
  if (char === '%' && comments && !isAccent(tex.charCodeAt(at + 1))) {
    const end = tex.indexOf('\n', at);
    return { kind: 'comment', text: '', end: end < 0 ? tex.length : end };
  }
  if (char !== '\\') return { kind: 'character', text: char, end: at + 1 };
  const nameEnd = lettersEnd(tex, at + 1);
  const name = nameEnd > at + 1 ? tex.slice(at + 1, nameEnd) : tex[at + 1] ?? '';
  if (name === 'verb') {
    const end = verbatimEnd(tex, nameEnd, comments, lastPlace);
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
 * The characters can also be line feeds, but not where the first one could end a comment instead, which is so when
 * `comments` aren't told from text.
 */
function verbatimEnd(tex: string, at: number, comments: boolean, lastPlace: ReturnType<typeof lastOnLine>): number | undefined {
  const start = tex[at] === '*' ? at + 1 : at;
  const delimiter = tex[start];
  if (delimiter === undefined || (delimiter === '\n' && !comments) || lastPlace(delimiter, start + 1) < 0) return undefined;
  return tex.indexOf(delimiter, start + 1) + 1;
}

/** What `.` doesn't match in KaTeX's pattern. */
const LINE_BREAKS: ReadonlySet<string> = new Set(['\n', '\r', '\u2028', '\u2029']);

/**
 * Tells where a character stands last on the line around `from`, its break included, or -1 if it isn't there at `from` or
 * after it. A search for each `\verb` would read the same line again and again when none of them closes.
 */
function lastOnLine(tex: string): (char: string, from: number) => number {
  let last = new Map<string, number>(), end = 0;
  return (char, from) => {
    if (from >= end) {
      last = new Map();
      for (end = from; end < tex.length;) {
        const next = tex[end]!;
        last.set(next, end++);
        if (LINE_BREAKS.has(next)) break;
      }
    }
    const at = last.get(char) ?? -1;
    return at < from ? -1 : at;
  };
}
