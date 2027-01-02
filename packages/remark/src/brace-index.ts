/** What the braces of a text enclose. Each answer takes constant time, however many `{{` ask. */
export type BraceIndex = {
  /** The offset of the `}` that closes the `{` at `open`, or -1. */
  closing(open: number): number;
  /**
   * Whether the text from `from` up to the `}` that closes it can be Calc by its shape: it has no braces, or it starts
   * with `{`, has a `;` or has a `{` that opens a record literal (`{ name:`, #298). Any other braces group something else.
   */
  calcShaped(from: number): boolean;
  /**
   * Whether that text can't be a number in Calc (#873): it has a backslash, a `;` outside its braces, a `"` right after
   * a value, as in `f"(x)`, or a Calc string and nothing that could make a number of it, such as a comparison, a call,
   * a list, a record or a binding.
   */
  neverNumber(from: number): boolean;
};

/** What a text has, its inner braces included. Only `OUTER_SEMICOLON` is about the text outside them. */
const BRACES = 1, BLOCK = 2, BACKSLASH = 4, OUTER_SEMICOLON = 8, STRING = 16, STRING_USE = 32, PRIME = 64;

/**
 * Reads a text once, from its end, in linear time. With `strings`, a closed Calc string (`"…"`) is skipped: braces,
 * semicolons and backslashes in it are text (#873).
 */
export function braceIndex(text: string, { strings = false }: { strings?: boolean } = {}): BraceIndex {
  const stringEnd = strings && text.includes('"') ? stringEnds(text) : undefined;
  const nonSpace = nextNonSpace(text);
  /** For each offset, the first `}` from there on that closes no `{` after the offset, or -1. */
  const closing = new Int32Array(text.length + 1).fill(-1);
  /** For each offset, what the text from there up to that `}` has. */
  const shape = new Uint8Array(text.length + 1);
  for (let i = text.length - 1; i >= 0; i--) {
    const char = text[i]!;
    if (char === '}') {
      closing[i] = i;
      continue;
    }
    let next = i + 1, has = charShape(text, i);
    if (char === '{') {
      if (closing[next]! < 0) continue;
      has |= shape[next]! & ~OUTER_SEMICOLON;
      next = closing[next]! + 1;
    } else if (char === '"' && stringEnd && stringEnd[next]! >= 0) {
      has |= STRING;
      next = stringEnd[next]! + 1;
    }
    closing[i] = closing[next]!;
    shape[i] = has | shape[next]!;
  }
  return {
    closing: open => (text[open] === '{' ? closing[open + 1]! : -1),
    calcShaped: from => !(shape[from]! & BRACES) || text[nonSpace[from]!] === '{' || (shape[from]! & BLOCK) !== 0,
    neverNumber: from => (shape[from]! & (BACKSLASH | OUTER_SEMICOLON | PRIME)) !== 0 || (shape[from]! & (STRING | STRING_USE)) === STRING,
  };
}

/** `{ name :` opens a record literal (#298). Excludes Cyrillic non-letters U+0482–U+0489 to match name-syntax.ts (#742, #748). */
const RECORD_OPEN = /\{\s*[A-Za-z_\u0400-\u0481\u048A-\u04FF][A-Za-z0-9_\u0400-\u0481\u048A-\u04FF]*\s*:/y;

/** What one character outside strings says about the text that has it. */
function charShape(text: string, at: number): number {
  const char = text[at]!;
  if (char === '{') {
    RECORD_OPEN.lastIndex = at;
    return BRACES | (RECORD_OPEN.test(text) ? BLOCK : 0);
  }
  if (char === ';') return BLOCK | OUTER_SEMICOLON;
  if (char === '\\') return BACKSLASH;
  if (char === '"') return followsValue(text, at) ? PRIME : 0;
  return '=([:'.includes(char) || text.startsWith('in', at) ? STRING_USE : 0;
}

/**
 * Calc's words that a string can follow. After any other word, a number or a closing bracket it can't; `in` needs an array.
 */
const BEFORE_STRING = new Set(['if', 'then', 'else', 'and', 'or', 'not', 'do']);

/** Whether a value ends right before `at`, or before the spaces there. Five characters tell each of these words from a longer one. */
function followsValue(text: string, at: number): boolean {
  let end = at;
  while (text[end - 1] === ' ' || text[end - 1] === '\t') end--;
  if (/[)\]}']/.test(text[end - 1] ?? '')) return true;
  const word = /[A-Za-z0-9_\u0400-\u0481\u048A-\u04FF]{1,5}$/.exec(text.slice(Math.max(0, end - 5), end))?.[0];
  return word !== undefined && !BEFORE_STRING.has(word);
}

/**
 * For each offset, the `"` that ends a Calc string which has the offset in it, or -1. As in Calc's lexer, a backslash
 * takes the next character with it, and a string ends on its line.
 */
function stringEnds(text: string): Int32Array {
  const ends = new Int32Array(text.length + 2).fill(-1);
  for (let i = text.length - 1; i >= 0; i--) {
    if (text[i] === '"') ends[i] = i;
    else if (text[i] === '\\') ends[i] = text[i + 1] === '\n' ? -1 : ends[i + 2]!;
    else if (text[i] !== '\n') ends[i] = ends[i + 1]!;
  }
  return ends;
}

/** For each offset, the first one from there on that isn't white space, or the length of the text. */
function nextNonSpace(text: string): Int32Array {
  const next = new Int32Array(text.length + 1).fill(text.length);
  for (let i = text.length - 1; i >= 0; i--) next[i] = /\s/.test(text[i]!) ? next[i + 1]! : i;
  return next;
}
