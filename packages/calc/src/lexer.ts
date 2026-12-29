import { type Span, utf8Bytes, MAX_STRING_BYTES } from './types.js';

export type Token =
  | { t: 'num'; value: number; span: Span }
  | { t: 'str'; value: string; span: Span }
  | { t: 'name'; value: string; span: Span }
  | { t: 'op'; value: string; span: Span }
  | { t: 'nl'; span: Span }
  | { t: 'sep'; value: ';'; span: Span }
  | { t: 'bad'; message: string; span: Span }
  | { t: 'eof'; span: Span };

// Letters only: exclude U+0482 (symbol) and U+0483..U+0489 (combining marks) from U+0400..U+04FF (#742).
const NAME_START = /[A-Za-z_\u0400-\u0481\u048A-\u04FF]/;
const NAME_PART = /[A-Za-z0-9_\u0400-\u0481\u048A-\u04FF]/;
/** Characters that look like an operator or a quote, and what to write instead. */
const LOOKALIKES: Record<string, string> = {
  '≤': '"<="', '≥': '">="', '≠': '"!="', '−': '"-" (a plain hyphen-minus)', '–': '"-" (a plain hyphen-minus)',
  '“': 'straight double quotes "…"', '”': 'straight double quotes "…"', '‘': 'straight double quotes "…"', '’': 'straight double quotes "…"',
};

const OPS = ['??', '==', '!=', '<=', '>=', '<', '>', '..', '(', ')', '{', '}', '[', ']', ':', ',', '=', '+', '-', '*', '/', '%', '^', '×', '÷'];

/**
 * Tokenize one block. Newlines and semicolons separate statements at the top level and directly
 * inside braces (#217 blocks); directly inside parentheses newlines continue the expression and
 * `;` is an error. The innermost open bracket decides.
 */
export function tokenize(block: string, text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0, line = 1, lineStart = 0;
  const open: ('(' | '{' | '[')[] = [];
  // Inside `( )` and an array's `[ ]` (#376) no statement can end, so newlines are spaces and `;` is an error.
  const inParens = (): boolean => open[open.length - 1] === '(' || open[open.length - 1] === '[';
  const span = (start: number, end: number): Span => ({ block, start, end, line, column: start - lineStart + 1 });
  while (i < text.length) {
    const c = text[i]!;
    if (c === '\n') {
      if (!inParens()) tokens.push({ t: 'nl', span: span(i, i + 1) });
      i++; line++; lineStart = i; continue;
    }
    if (c === ';' && !inParens()) { tokens.push({ t: 'sep', value: ';', span: span(i, i + 1) }); i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; continue; }
    if (c === '"') {
      const start = i++;
      let closed = false;
      while (i < text.length && text[i] !== '\n') {
        const ch = text[i++];
        if (ch === '"') { closed = true; break; }
        if (ch === '\\' && i < text.length && text[i] !== '\n') i++;
      }
      const at = span(start, i);
      if (!closed) tokens.push({ t: 'bad', message: 'unterminated string literal', span: at });
      else {
        try {
          const value: string = JSON.parse(text.slice(start, i));
          if (/[\uD800-\uDFFF]/u.test(value))
            tokens.push({ t: 'bad', message: 'unpaired surrogate in string literal', span: at });
          else if (utf8Bytes(value) > MAX_STRING_BYTES)
            tokens.push({ t: 'bad', message: 'string exceeds 4096 UTF-8 bytes', span: at });
          else tokens.push({ t: 'str', value, span: at });
        } catch {
          tokens.push({ t: 'bad', message: 'invalid JSON escape or control character in string literal', span: at });
        }
      }
      continue;
    }
    // Field access (#298): a `.` right after a name, `)`, `}` or `]` (an element, #507), and not part of `..`.
    if (c === '.' && text[i + 1] !== '.') {
      const prev = tokens[tokens.length - 1];
      if (prev && prev.span.end === i && (prev.t === 'name' || (prev.t === 'op' && (prev.value === ')' || prev.value === '}' || prev.value === ']')))) {
        if (NAME_START.test(text[i + 1] ?? '')) tokens.push({ t: 'op', value: '.', span: span(i, i + 1) });
        else tokens.push({ t: 'bad', message: 'expected a field name after "."', span: span(i, i + 1) });
        i++;
        continue;
      }
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(text[i + 1] ?? ''))) {
      const start = i;
      while (i < text.length && /[0-9_]/.test(text[i]!)) i++;
      if (text[i] === '.' && text[i + 1] !== '.') { i++; while (i < text.length && /[0-9_]/.test(text[i]!)) i++; }
      if ((text[i] === 'e' || text[i] === 'E') && /[0-9+-]/.test(text[i + 1] ?? '')) {
        i++; if (text[i] === '+' || text[i] === '-') i++;
        while (i < text.length && /[0-9]/.test(text[i]!)) i++;
      }
      const raw = text.slice(start, i);
      const value = Number(raw.replace(/_/g, ''));
      if (/_$|__|_\.|\._/.test(raw)) tokens.push({ t: 'bad', message: `badly placed "_" in number ${raw}`, span: span(start, i) });
      else if (!Number.isFinite(value)) tokens.push({ t: 'bad', message: `invalid number ${raw}`, span: span(start, i) });
      else tokens.push({ t: 'num', value, span: span(start, i) });
      continue;
    }
    if (NAME_START.test(c)) {
      const start = i;
      while (i < text.length && NAME_PART.test(text[i]!)) i++;
      tokens.push({ t: 'name', value: text.slice(start, i), span: span(start, i) });
      continue;
    }
    const op = OPS.find(o => text.startsWith(o, i));
    if (op) {
      if (op === '(' || op === '{' || op === '[') open.push(op);
      // A mismatched closer is left to the parser to report; it doesn't change the bracket stack.
      if ((op === ')' && open[open.length - 1] === '(') || (op === '}' && open[open.length - 1] === '{') || (op === ']' && open[open.length - 1] === '[')) open.pop();
      const value = op === '×' ? '*' : op === '÷' ? '/' : op;
      tokens.push({ t: 'op', value, span: span(i, i + op.length) });
      i += op.length;
      continue;
    }
    // One whole character, an emoji or other astral character included, with a hint for the
    // typographic forms of operators and quotes that documents often contain (#635).
    const ch = String.fromCodePoint(text.codePointAt(i)!);
    const hint = LOOKALIKES[ch];
    tokens.push({ t: 'bad', message: `unexpected character "${ch}"${hint ? `; use ${hint}` : ''}`, span: span(i, i + ch.length) });
    i += ch.length;
  }
  tokens.push({ t: 'eof', span: span(i, i) });
  return tokens;
}
