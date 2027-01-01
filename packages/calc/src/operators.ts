/** How tightly the operators bind, which lines they continue, and which pairs need parentheses. */
import type { Token } from './lexer.js';
import { ParseError } from './parse-error.js';
import type { Span } from './types.js';

/** `in` (#423) is a comparison: it binds like `==` and, like the others, can't be chained. */
export const BIN_PREC: Record<string, number> = { or: 1, and: 2, in: 4, '==': 4, '!=': 4, '<': 4, '<=': 4, '>': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6, '^': 8 };
export const COMPARISONS = new Set(['==', '!=', '<', '<=', '>', '>=', 'in']);
/** `with` binds below arithmetic and above comparisons (#323): `y with z == w` is `(y with z) == w`. */
export const WITH_PREC = 4.5;

/**
 * How tightly a unary minus reads its operand: looser than `^`, as tightly as the right side of `*`.
 */
export const MINUS_PREC = 7;
/** Above every operator: only one operand, with its sign, is read after `??` (#547). */
export const OPERAND_PREC = 9;
/** The operator to the left of an operand, as the error about `??` names it (#547). */
export type Beside = string | undefined;
/** Not a binary operator but a sign: of any operand, or of an operand of `??` (no operator is spelled this way). */
export const SIGN = 'sign', SIGNED_OPERAND = '?? sign';
/**
 * `??` next to another operator (#547). `a ?? 0 + 10` reads as `a ?? (0 + 10)` in other languages and as
 * `(a ?? 0) + 10` to most authors, so neither is guessed: the error is at the second operator.
 */
export function mixedCoalesce(left: string, right: string, span: Span): ParseError {
  if (left === 'with' || right === 'with') return new ParseError('"??" gives a number, so it can\'t be next to "with"; use it inside the record, such as { n: x ?? 0 }', span);
  const [a, b] = left === 'not' ? ['not (a ?? b)', '(not a) ?? b'] : right === 'not' ? ['a ?? (not b)', undefined]
    : left === '??' ? [`(a ?? b) ${right} c`, `a ?? (b ${right} c)`] : [`a ${left} (b ?? c)`, `(a ${left} b) ?? c`];
  return new ParseError(`"??" next to "${left === '??' ? right : left}" needs parentheses: write ${a}${b ? ` or ${b}` : ''}`, span);
}

/** A token that continues a complete expression after a newline (#361): a binary operator or `with`. */
export function infix(t: Token): boolean { return (t.t === 'op' || t.t === 'name') && (Object.hasOwn(BIN_PREC, t.value) || t.value === 'with' || t.value === '??'); }
