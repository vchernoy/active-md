/** What is left of a statement with an error: where the next one starts, and the names it still defines. */
import { builtin, RESERVED } from './builtins.js';
import { PLACEHOLDER } from './internal-names.js';
import type { Token } from './lexer.js';
import type { ParseError } from './parse-error.js';
import { patternNames } from './patterns.js';
import type { StatementOf } from './statement.js';
import type { TokenCursor } from './token-cursor.js';
import type { Diagnostic, Span } from './types.js';

/**
 * After the error `e` in the statement at index `begin`, move `p`, which has read past the error, to the end of the
 * statement. The names that the statement clearly defines still count as defined, so their uses don't add "unknown name";
 * without one, the caller reports the error itself.
 */
export function recover(p: TokenCursor, begin: number, e: ParseError): StatementOf<'broken'>[] {
  const end = resume(p, begin, errorIndex(p, begin, e));
  const tokens = p.slice(begin, end).filter(t => t.t !== 'nl');
  tokens.push({ t: 'eof', span: p.at(end).span });
  p.pos = end;
  const error: Diagnostic = { severity: 'error', message: e.message, span: e.span };
  const named = definedName(tokens);
  const fn = tokens[0]!.t === 'name' && tokens[0]!.value === 'fn';
  if (named) return [{ kind: 'broken', name: named.value, nameSpan: named.span, error, ...(fn ? { function: true as const } : {}) }];
  // A malformed destructuring defines each of its names (#357). The shared error is reported once.
  return patternNames(tokens).map(n => ({ kind: 'broken', name: n.value, nameSpan: n.span, error }));
}

/**
 * The token to resume from: the one the error names, not the one where the parser stopped. A failed parse may
 * already have read the `;` or newline that ends this statement (#362 review).
 */
function errorIndex(p: TokenCursor, begin: number, e: ParseError): number {
  let at = begin;
  while (at < p.pos && p.at(at).span.start < e.span.start) at++;
  // A split operator reports at `not` but recovery must include the later `in` line.
  // By position, as a module's parser has tokens of its own.
  const resumeAt = e.resumeAt?.span.start ?? -1;
  while (p.at(at).t !== 'eof' && p.at(at).span.start < resumeAt) at++;
  return at;
}

/** Where to resume after an error in the statement starting at `begin`: the first newline or `;` outside braces, at or after `at`. */
function resume(p: TokenCursor, begin: number, at: number): number {
  let k = begin, braces = 0;
  for (; p.at(k).t !== 'eof'; k++) {
    const t = p.at(k);
    if (t.t === 'op' && t.value === '{') braces++;
    else if (t.t === 'op' && t.value === '}') braces = Math.max(0, braces - 1);
    else if ((t.t === 'nl' || t.t === 'sep') && braces === 0 && k >= at) break;
  }
  return k;
}

/** The name a statement defines, if its start is well-formed ("name =", "input name" or "fn name"), and the name is allowed. */
function definedName(tokens: Token[]): { value: string; span: Span } | undefined {
  const [a, b] = tokens;
  const name = a?.t === 'name' && (a.value === 'input' || a.value === 'fn') ? (b?.t === 'name' ? b : undefined)
    : a?.t === 'name' && b?.t === 'op' && b.value === '=' ? a : undefined;
  if (!name || name.value === PLACEHOLDER || RESERVED.has(name.value) || builtin(name.value)) return undefined;
  return { value: name.value, span: name.span };
}
