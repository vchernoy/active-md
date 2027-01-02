/** What the braces of a text enclose. Each answer takes constant time, however many `{{` ask. */
export type BraceIndex = {
  /** The offset of the `}` that closes the `{` at `open`, or -1. */
  closing(open: number): number;
  /**
   * Whether the text from `from` up to `to` can be Calc by its shape: it has no braces, or it starts with `{`, has a
   * `;` or has a `{` that opens a record literal (`{ name:`, #298). Any other braces group something else.
   */
  calcShaped(from: number, to: number): boolean;
};

/** Reads a text once, in linear time. */
export function braceIndex(text: string): BraceIndex {
  const closing = closingBraces(text);
  const nonSpace = nextNonSpace(text);
  // `{ name :` opens a record literal (#298). Exclude Cyrillic non-letters U+0482–U+0489 to match name-syntax.ts (#742, #748).
  const recordOpen = /\{\s*[A-Za-z_\u0400-\u0481\u048A-\u04FF][A-Za-z0-9_\u0400-\u0481\u048A-\u04FF]*\s*:/y;
  const braces = countsBefore(text, char => char === '{');
  const semicolons = countsBefore(text, char => char === ';');
  const records = countsBefore(text, (char, at) => {
    if (char !== '{') return false;
    recordOpen.lastIndex = at;
    return recordOpen.test(text);
  });
  return {
    closing: open => closing[open]!,
    calcShaped: (from, to) => {
      const has = (counts: Int32Array): boolean => counts[to]! > counts[from]!;
      return !has(braces) || text[nonSpace[from]!] === '{' || has(semicolons) || has(records);
    },
  };
}

/** For each `{`, the offset of its `}`; -1 for one that never closes, and for every other character. */
function closingBraces(text: string): Int32Array {
  const closing = new Int32Array(text.length).fill(-1);
  const open: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') open.push(i);
    else if (text[i] === '}' && open.length) closing[open.pop()!] = i;
  }
  return closing;
}

/** For each offset, how many characters before it count. So two offsets tell whether one is between them. */
function countsBefore(text: string, counted: (char: string, at: number) => boolean): Int32Array {
  const counts = new Int32Array(text.length + 1);
  for (let i = 0; i < text.length; i++) counts[i + 1] = counts[i]! + (counted(text[i]!, i) ? 1 : 0);
  return counts;
}

/** For each offset, the first one from there on that isn't white space, or the length of the text. */
function nextNonSpace(text: string): Int32Array {
  const next = new Int32Array(text.length + 1).fill(text.length);
  for (let i = text.length - 1; i >= 0; i--) next[i] = /\s/.test(text[i]!) ? next[i + 1]! : i;
  return next;
}
