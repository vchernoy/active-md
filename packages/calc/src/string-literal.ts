import { MAX_STRING_BYTES, utf8Bytes } from './types.js';

/** The text in double quotes that starts at `start`: where it ends, and its value or what is wrong with it. */
export function readString(text: string, start: number): { end: number; value: string } | { end: number; problem: string } {
  const { end, closed } = stringEnd(text, start);
  if (!closed) return { end, problem: 'unterminated string literal' };
  let value: string;
  try { value = JSON.parse(text.slice(start, end)); }
  catch { return { end, problem: 'invalid JSON escape or control character in string literal' }; }
  if (/[\uD800-\uDFFF]/u.test(value)) return { end, problem: 'unpaired surrogate in string literal' };
  if (utf8Bytes(value) > MAX_STRING_BYTES) return { end, problem: 'string exceeds 4096 UTF-8 bytes' };
  return { end, value };
}

/** After the closing quote, or where the line ends without one: a text can't go on in the next line, not even after a `\`. */
function stringEnd(text: string, start: number): { end: number; closed: boolean } {
  let i = start + 1;
  while (i < text.length && text[i] !== '\n') {
    const c = text[i++];
    if (c === '"') return { end: i, closed: true };
    if (c === '\\' && i < text.length && text[i] !== '\n') i++;
  }
  return { end: i, closed: false };
}
