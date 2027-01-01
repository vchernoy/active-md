/**
 * The place a parser has reached in a block's tokens: reading and looking ahead, newlines read as spaces (#361), and
 * telling a destructuring pattern from an expression. It knows nothing about expressions or statements beyond that.
 */
import type { Token } from './lexer.js';
import { checkName, join, ParseError } from './parse-error.js';
import { ARRAY_PATTERN_HINT, arrayPatternClose, patternClose, readRecordPattern, type PatternReader, type RecordPattern } from './patterns.js';
import type { Span } from './types.js';

export const isOp = (t: Token, value: string): boolean => t.t === 'op' && t.value === value;
export const isWord = (t: Token, value: string): boolean => t.t === 'name' && t.value === value;

/** A token that could also start a statement, so reading the newline before it as a space may surprise (#361). */
function canStart(t: Token): boolean {
  if (t.t === 'num' || t.t === 'str') return true;
  if (t.t === 'name') return !['with', 'and', 'or', 'in', 'then', 'else'].includes(t.value);
  return t.t === 'op' && ['(', '-', '+', '{'].includes(t.value);
}

/**
 * A newline read as a space (#361) before a token that could also start a statement. `next` is the token's index.
 * An error near one gets a hint to end the line with ";".
 */
export type GluedLine = { before: Span; next: number };

export class TokenCursor {
  private p = 0;
  readonly glued: GluedLine[] = [];
  constructor(private readonly tokens: readonly Token[]) {}
  peek(): Token { return this.tokens[this.p]!; }
  next(): Token { return this.tokens[this.p++]!; }
  prev(): Token { return this.tokens[this.p - 1]!; }
  /** The token at index `k` of the block. */
  at(k: number): Token { return this.tokens[k]!; }
  /** The tokens from index `from` up to, but not including, `to`. */
  slice(from: number, to: number): Token[] { return this.tokens.slice(from, to); }
  get pos(): number { return this.p; }
  set pos(k: number) { this.p = k; }
  atEnd(): boolean { const t = this.peek(); return t.t === 'nl' || t.t === 'eof'; }
  /** Where a statement may end: a newline, `;` or the end of the text. */
  atStatementEnd(): boolean { const t = this.peek(); return t.t === 'nl' || t.t === 'sep' || t.t === 'eof'; }
  expectOp(value: string): Token {
    const t = this.next();
    if (t.t !== 'op' || t.value !== value) throw new ParseError(`expected "${value}"`, t.span);
    return t;
  }
  /** The index of the first token at or after `k` that isn't a newline. */
  past(k = this.p): number { while (this.tokens[k]!.t === 'nl') k++; return k; }
  /** Skip newlines where no statement can end, such as inside a record, so that nothing needs a hint (#361). */
  skipLines(): void { while (this.peek().t === 'nl') this.p++; }
  /** Read newlines here as spaces (#361): the statement continues. */
  continueLine(): void {
    if (this.peek().t !== 'nl') return;
    const k = this.past();
    if (this.p > 0 && canStart(this.tokens[k]!)) this.glued.push({ before: this.tokens[this.p - 1]!.span, next: k });
    this.p = k;
  }
  /** Continue across newlines when the token after them satisfies `test`, as a statement goes on as long as it can. */
  continueIf(test: (t: Token) => boolean): void { if (this.peek().t === 'nl' && test(this.tokens[this.past()]!)) this.continueLine(); }

  /** The index of the `}` of the record pattern or block that starts at `k`, or -1. */
  patternEnd(k = this.p): number { return patternClose(this.tokens, k); }
  /** The index of the `]` of the array pattern that starts at `k`, or -1. */
  arrayPatternEnd(k = this.p): number { return arrayPatternClose(this.tokens, k); }
  /** True when a destructuring `{ … } =` starts here (#357): `{`, its matching `}`, then `=`. */
  atPattern(): boolean { return this.defines(this.patternEnd()); }
  /** True when an array pattern `[ … ] =` starts here (#844). */
  atArrayPattern(): boolean { return this.defines(this.arrayPatternEnd()); }
  /** True when `=` follows the name or the pattern that ends at index `last`; -1 is no pattern. */
  private defines(last: number): boolean { return last >= 0 && isOp(this.tokens[this.past(last + 1)]!, '='); }
  /**
   * Where a name is expected (a loop element, a parameter), `[ … ]` is an array pattern: say it is not supported (#844).
   * After a statement's pattern, parsing resumes past its `=` and the start of its right side, which can be on later lines;
   * when the right side is missing, the statement on the next line is kept.
   */
  rejectArrayPattern(): void {
    const close = this.arrayPatternEnd();
    if (close < 0) return;
    const equals = this.past(close + 1);
    let resumeAt: Token | undefined;
    if (isOp(this.tokens[equals]!, '=')) {
      const value = this.past(equals + 1);
      resumeAt = this.tokens[value > equals + 1 && this.startsStatement(value) ? equals + 1 : value];
    }
    throw new ParseError(ARRAY_PATTERN_HINT, join(this.peek().span, this.tokens[close]!.span), resumeAt);
  }
  /** True when the tokens at `k` read as a statement of their own, not as an expression: `name =`, `{ … } =`, `input`, `fn`, `module`, `assert`. */
  private startsStatement(k: number): boolean {
    const t = this.tokens[k]!;
    if (t.t === 'name') return this.defines(k) || t.value === 'input' || t.value === 'fn' || t.value === 'assert' || (t.value === 'module' && this.tokens[k + 1]!.t === 'name');
    return this.defines(Math.max(this.patternEnd(k), this.arrayPatternEnd(k)));
  }
  /** What patterns.ts reads a pattern with: this cursor's tokens, and the parser's errors and name rules. */
  private readonly patterns: PatternReader = {
    peek: () => this.peek(),
    next: () => this.next(),
    fail: (message, span) => { throw new ParseError(message, span); },
    checkName,
  };
  /** A record pattern `{ x, y: name, … }` (#357, #809), at `{`, with nothing after it. */
  recordPattern(): RecordPattern { return readRecordPattern(this.patterns); }
}
