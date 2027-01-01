/** What is between the braces of a directive, and where that starts in the source. */
export type AttributeBlock = { body: string; at: number };

/**
 * The attribute blocks of directive-shaped text, `:name[label]{body}`, whether or not Markdown reads it as a directive.
 * A label or a block ends on the line it starts on. `start`: where the text starts in the source. This is one linear pass:
 * every lookup of a closing `]` or `}` is O(1).
 */
export function findAttributeBlocks(text: string, start: number): AttributeBlock[] {
  if (!text.includes(':') || !text.includes('{') || !text.includes('}')) return [];
  const blocks: AttributeBlock[] = [];
  const brace = nextOnLine(text, '}');
  const bracket = text.includes('[') ? nextOnLine(text, ']') : undefined;
  const word = /[\w-]/;
  let i = 0;
  while (i < text.length) {
    if (text[i] !== ':' || (i > 0 && /[\\\w:]/.test(text[i - 1]!))) { i++; continue; }
    let j = i;
    while (text[j] === ':') j++;
    if (!/[A-Za-z]/.test(text[j] ?? '')) { i = j; continue; }
    while (j < text.length && word.test(text[j]!)) j++;
    if (text[j] === '[') {
      const close = bracket?.[j + 1] ?? -1;
      if (close < 0) { i = j; continue; }
      j = close + 1;
    }
    if (text[j] !== '{') { i = j; continue; }
    const close = brace[j + 1] ?? -1;
    if (close < 0) { i = j + 1; continue; }
    blocks.push({ body: text.slice(j + 1, close), at: start + j + 1 });
    i = close + 1;
  }
  return blocks;
}

/** For every index of the text, where the next `ch` on the same line is, or -1. */
function nextOnLine(text: string, ch: string): Int32Array {
  const next = new Int32Array(text.length + 1).fill(-1);
  for (let i = text.length - 1; i >= 0; i--) next[i] = text[i] === ch ? i : text[i] === '\n' ? -1 : next[i + 1]!;
  return next;
}
