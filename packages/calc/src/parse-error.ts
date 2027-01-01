/** How the modules that read a calc block report a problem: a message and the place in the source it is about. */
import { builtin, RESERVED } from './builtins.js';
import { PLACEHOLDER } from './internal-names.js';
import type { Token } from './lexer.js';
import type { Span } from './types.js';

/** `resumeAt`: the token to look for the statement's end from, when it is not the one at `span`. */
export class ParseError extends Error { constructor(message: string, readonly span: Span, readonly resumeAt?: Token) { super(message); } }

/** From the start of `a` to the end of `b`. */
export function join(a: Span, b: Span): Span { return { ...a, end: b.end }; }

/**
 * The error for a token that can't continue the statement (`where`: "after the expression", …).
 * A token the lexer already rejected keeps its own message, such as `unexpected character "≤"`
 * (#635); a string or the end of the line is named instead of printing an empty `""`.
 */
export function unexpectedToken(t: Token, where: string): ParseError {
  if (t.t === 'bad') return new ParseError(t.message, t.span);
  const what = t.t === 'op' || t.t === 'name' ? `"${t.value}"` : t.t === 'num' ? `"${String(t.value)}"` : t.t === 'sep' ? '";"' : t.t === 'str' ? 'string' : 'end of the line';
  return new ParseError(`unexpected ${what} ${where}`, t.span);
}

/** Reject a name that can't be defined. */
export function checkName(name: string, span: Span): void {
  if (name === PLACEHOLDER) throw new ParseError('"_" is a placeholder; give the value a name', span);
  if (RESERVED.has(name)) throw new ParseError(`"${name}" is a reserved word`, span);
  if (builtin(name)) throw new ParseError(`"${name}" is a built-in function and can't be redefined`, span);
}
