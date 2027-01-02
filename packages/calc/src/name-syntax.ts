/** Names as Calc writes them: Latin and Cyrillic letters, digits and `_`, without a digit at the start. */

// Letters only: exclude U+0482 (symbol) and U+0483..U+0489 (combining marks) from U+0400..U+04FF (#742).
const NAME_START = /[A-Za-z_\u0400-\u0481\u048A-\u04FF]/;
const NAME_PART = /[A-Za-z0-9_\u0400-\u0481\u048A-\u04FF]/;

/** Whether a name starts at `i`. */
export const startsName = (text: string, i: number): boolean => NAME_START.test(text[i] ?? '');

/** Where the name that starts at `start` ends. */
export function nameEnd(text: string, start: number): number {
  let i = start;
  while (i < text.length && NAME_PART.test(text[i]!)) i++;
  return i;
}

/** Whether all of `text` is one name. Words of the language, such as `input`, count: where one can't stand is up to the parser. */
export const isName = (text: string): boolean => startsName(text, 0) && nameEnd(text, 0) === text.length;
