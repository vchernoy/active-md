import { nameEnd, startsName } from './name-syntax.js';
import { readNumber, startsNumber } from './number-literal.js';
import { createOpenBrackets } from './open-brackets.js';
import { readString } from './string-literal.js';
import { readOperator, unexpectedCharacter } from './symbols.js';
import type { Span } from './types.js';

export type Token =
  | { t: 'num'; value: number; span: Span }
  | { t: 'str'; value: string; span: Span }
  | { t: 'name'; value: string; span: Span }
  | { t: 'op'; value: string; span: Span }
  | { t: 'nl'; span: Span }
  | { t: 'sep'; value: ';'; span: Span }
  | { t: 'bad'; message: string; span: Span }
  | { t: 'eof'; span: Span };

/** A place in the line that is being read. */
type SpanOf = (start: number, end: number) => Span;

/**
 * Tokenize one block. Newlines and semicolons separate statements at the top level and directly
 * inside braces (#217 blocks); directly inside parentheses newlines continue the expression and
 * `;` is an error. The innermost open bracket decides.
 */
export function tokenize(block: string, text: string): Token[] {
  const tokens: Token[] = [];
  const brackets = createOpenBrackets();
  let i = 0, line = 1, lineStart = 0;
  const span: SpanOf = (start, end) => ({ block, start, end, line, column: start - lineStart + 1 });
  while (i < text.length) {
    const c = text[i]!;
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '\n') {
      if (brackets.canEndStatement()) tokens.push({ t: 'nl', span: span(i, i + 1) });
      i++; line++; lineStart = i; continue;
    }
    if (c === '/' && text[i + 1] === '/') { i = lineEnd(text, i); continue; }
    const token: Token = c === ';' && brackets.canEndStatement() ? { t: 'sep', value: ';', span: span(i, i + 1) }
      : readToken(text, i, tokens[tokens.length - 1], span);
    if (token.t === 'op') brackets.pass(token.value);
    tokens.push(token);
    i = token.span.end;
  }
  tokens.push({ t: 'eof', span: span(i, i) });
  return tokens;
}

function lineEnd(text: string, start: number): number {
  const end = text.indexOf('\n', start);
  return end < 0 ? text.length : end;
}

/** The token that starts at `start`. `previous`: the one before it, if any. */
function readToken(text: string, start: number, previous: Token | undefined, span: SpanOf): Token {
  if (text[start] === '"') {
    const read = readString(text, start), at = span(start, read.end);
    return 'problem' in read ? { t: 'bad', message: read.problem, span: at } : { t: 'str', value: read.value, span: at };
  }
  if (readsField(text, start, previous)) {
    const at = span(start, start + 1);
    return startsName(text, start + 1) ? { t: 'op', value: '.', span: at } : { t: 'bad', message: 'expected a field name after "."', span: at };
  }
  if (startsNumber(text, start)) {
    const read = readNumber(text, start), at = span(start, read.end);
    return 'problem' in read ? { t: 'bad', message: read.problem, span: at } : { t: 'num', value: read.value, span: at };
  }
  if (startsName(text, start)) {
    const end = nameEnd(text, start);
    return { t: 'name', value: text.slice(start, end), span: span(start, end) };
  }
  const op = readOperator(text, start);
  if (op) return { t: 'op', value: op.value, span: span(start, op.end) };
  const { end, problem } = unexpectedCharacter(text, start);
  return { t: 'bad', message: problem, span: span(start, end) };
}

/** Field access (#298): a `.` right after a name, `)`, `}` or `]` (an element, #507), and not part of `..`. */
function readsField(text: string, i: number, previous: Token | undefined): boolean {
  if (text[i] !== '.' || text[i + 1] === '.' || previous?.span.end !== i) return false;
  return previous.t === 'name' || (previous.t === 'op' && (previous.value === ')' || previous.value === '}' || previous.value === ']'));
}
