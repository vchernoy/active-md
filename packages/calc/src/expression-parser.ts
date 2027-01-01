/**
 * Reads one expression: operators by precedence, calls, arrays, field and element reads, and `if`. Loops and `{ … }` have
 * their own modules, which read their parts through this parser.
 */
import { RESERVED } from './builtins.js';
import { parseBlock } from './block-syntax.js';
import type { Token } from './lexer.js';
import { parseFor, parseLoop, startsLoop } from './loop-syntax.js';
import { resolveModuleCall } from './module-call.js';
import { BIN_PREC, COMPARISONS, infix, MINUS_PREC, mixedCoalesce, OPERAND_PREC, SIGN, SIGNED_OPERAND, WITH_PREC, type Beside } from './operators.js';
import { join, ParseError } from './parse-error.js';
import { bindsName, type PatternField, type RecordPattern } from './patterns.js';
import { isOp, isWord, TokenCursor } from './token-cursor.js';
import type { Expr, LocalDefinition, ModuleCalls, Span } from './types.js';

/** What the parser of a block knows besides its text. */
export type ParseContext = {
  /** How deep expressions may nest. */
  readonly maxDepth: number;
  /** The document line of the block's first line; calls then record their document line (#286). */
  readonly firstLine?: number | undefined;
  /** The modules defined so far, whose calls are resolved here. */
  readonly calculators?: ModuleCalls | undefined;
  /** The host's locale, kept on each `text` call (#551). */
  readonly locale?: string | undefined;
  /** The host's module this is in; calls then record it instead of a line (#783). */
  readonly module?: string | undefined;
};

export class ExprParser extends TokenCursor {
  readonly maxDepth: number;
  /** True while a `for` body is read: there an `if` may leave out else to skip the element (#396). */
  private skips = false;
  /** Height of every node built so far. Left-associative chains grow the tree without recursing, so recursion depth alone doesn't bound it. */
  private heights = new WeakMap<Expr, number>();
  /**
   * True while an input's default is read (#423): there `in` starts the range, as in
   * `input x = 5 in 0..10`, so it ends the expression. Brackets clear it, so `(e in xs)` still works.
   */
  private noIn = false;
  constructor(tokens: readonly Token[], readonly context: ParseContext) {
    super(tokens);
    this.maxDepth = context.maxDepth;
  }
  /** Record a new node's height and reject trees deeper than the limit, so later recursive walks stay bounded. */
  node<E extends Expr>(e: E, ...children: Expr[]): E {
    const h = 1 + Math.max(0, ...children.map(c => this.heights.get(c) ?? 1));
    if (h > this.maxDepth) throw new ParseError('expression is nested too deeply', e.span);
    this.heights.set(e, h);
    return e;
  }
  /** `{ x, y: name, … } = expr` (#357), at `{`: the pattern, and the expression its names read. */
  destructure(depth: number): { pattern: RecordPattern; expr: Expr } {
    const pattern = this.recordPattern();
    if (!bindsName(pattern)) throw new ParseError('the pattern defines no names', join(pattern.open, pattern.close));
    this.continueLine();
    this.expectOp('=');
    this.continueLine();
    if (this.atStatementEnd() || isOp(this.peek(), '}')) throw new ParseError('the expression is incomplete', this.peek().span);
    return { pattern, expr: this.expr(0, depth + 1) };
  }
  /** `of.field`, read by a destructured name (#357), positioned at the field in the pattern. */
  fieldOf(of: Expr, f: PatternField): Expr {
    return this.node({ kind: 'field', of, name: f.field, nameSpan: f.fieldSpan, span: f.fieldSpan }, of);
  }
  /** `result` in a block that first defines `defs`, which the author wrote elsewhere, as in a pattern (#809), or not at all (#356). */
  withLocals(defs: LocalDefinition[], result: Expr): Extract<Expr, { kind: 'block' }> { return this.node({ kind: 'block', defs, result, span: result.span }, ...defs.map(d => d.expr), result); }
  /** An input's default (#423): an expression that stops before a top-level `in`, which starts its range. */
  beforeIn(): Expr {
    this.noIn = true;
    try { return this.expr(); } finally { this.noIn = false; }
  }
  /** Read the body of a loop. `skips`: an `if` may leave out else there to skip the element, also in an `if` or a block inside it. */
  body(skips: boolean, read: () => Expr): Expr {
    const saved = this.skips;
    this.skips = skips;
    try { return read(); } finally { this.skips = saved; }
  }
  /** A delimited subexpression (brackets or an if condition): `in` means membership, not an input range. */
  private bracketed<R>(read: () => R): R {
    const saved = this.noIn;
    this.noIn = false;
    try { return read(); } finally { this.noIn = saved; }
  }
  /** `beside`: the operator whose right operand this is, when `??` must not follow without parentheses (#547). */
  expr(minPrec = 0, depth = 0, beside?: Beside): Expr {
    if (depth > this.maxDepth) throw new ParseError('expression is nested too deeply', this.peek().span);
    let left = this.unary(depth, beside);
    let compared = false;
    /** True once this level has read a `??`: any other operator after it needs parentheses (#547). */
    let coalesced = false;
    for (;;) {
      // A line that starts with `not in` continues too (#423), as one starting with `in` does.
      if (this.peek().t === 'nl') {
        const k = this.past();
        // Attach a split operator to its left operand so it gets one targeted error, without a glue hint.
        if (isWord(this.at(k), 'not') && this.at(k + 1).t === 'nl'
          && isWord(this.at(this.past(k + 1)), 'in')) this.pos = k;
        else if (infix(this.at(k)) || (isWord(this.at(k), 'not') && isWord(this.at(k + 1), 'in'))) this.continueLine();
      }
      const t = this.peek();
      if (isOp(t, '??')) {
        // `a ?? b ?? c` is read by the outer level, from the left; `-a ?? b` is `(-a) ?? b`.
        if (beside === '??' || beside === SIGN || beside === SIGNED_OPERAND) break;
        if (beside !== undefined) throw mixedCoalesce(beside, '??', t.span);
        this.next();
        const right = this.expr(OPERAND_PREC, depth + 1, '??');
        left = this.node({ kind: 'coalesce', left, right, span: join(left.span, right.span) }, left, right);
        coalesced = true;
        continue;
      }
      if (t.t === 'name' && t.value === 'with') {
        if (coalesced) throw mixedCoalesce('??', 'with', t.span);
        if (WITH_PREC < minPrec) break;
        this.next();
        this.continueLine();
        const after = this.peek();
        const add = after.t === 'name' && after.value === 'new' ? this.next() : undefined;
        // The right side includes arithmetic, so `y with z + 1` is `y with (z + 1)`.
        const rec = this.expr(BIN_PREC['+']!, depth + 1, 'with');
        left = this.node({ kind: 'with', base: left, rec, add: !!add, opSpan: add ? join(t.span, add.span) : t.span, span: join(left.span, rec.span) }, left, rec);
        continue;
      }
      // `e not in xs` (#423) is `not (e in xs)`: `not` right before `in`, on the same line.
      if (isWord(t, 'not') && this.at(this.pos + 1).t === 'nl') {
        const next = this.past(this.pos + 1);
        if (isWord(this.at(next), 'in'))
          throw new ParseError('write "not in" on one line', t.span, this.at(next));
      }
      const notIn = isWord(t, 'not') && isWord(this.at(this.pos + 1), 'in');
      if (t.t !== 'op' && t.t !== 'name') break;
      if (!notIn && !Object.hasOwn(BIN_PREC, t.value)) break;
      const prec = notIn ? BIN_PREC.in! : BIN_PREC[t.value]!;
      if (prec < minPrec) break;
      if (this.noIn && (notIn || isWord(t, 'in'))) break;
      // `a ?? -b ^ 2`: the minus is only a sign on the operand of `??`.
      if (coalesced || beside === SIGNED_OPERAND) throw mixedCoalesce('??', notIn ? 'not in' : t.value, t.span);
      if ((notIn || COMPARISONS.has(t.value)) && compared)
        throw new ParseError('comparisons cannot be chained; use and', t.span);
      this.next();
      if (notIn) {
        this.next();
        const right = this.expr(WITH_PREC, depth + 1, 'not in');
        const test = this.node({ kind: 'bin', op: 'in', left, right, span: join(left.span, right.span) }, left, right);
        left = this.node({ kind: 'not', arg: test, span: test.span }, test);
        compared = true;
        continue;
      }
      if (COMPARISONS.has(t.value)) compared = true;
      // ^ is right-associative; the others are left-associative.
      // A comparison's right side includes `with` (#323), which binds tighter.
      const right = this.expr(t.value === '^' ? prec : COMPARISONS.has(t.value) ? WITH_PREC : prec + 1, depth + 1, t.value);
      left = this.node({ kind: 'bin', op: t.value as '+', left, right, span: join(left.span, right.span) }, left, right);
    }
    return left;
  }
  private unary(depth: number, beside?: Beside): Expr {
    this.continueLine(); // after an operator, `=`, `(`, `then`…, the expression goes on (#361)
    const t = this.peek();
    if (t.t === 'name' && t.value === 'not') {
      if (beside === '??' || beside === SIGNED_OPERAND) throw mixedCoalesce('??', 'not', t.span);
      this.next();
      const arg = this.expr(3, depth + 1, 'not');
      return this.node({ kind: 'not', arg, span: join(t.span, arg.span) }, arg);
    }
    // A sign on an operand of `??` is fine; an operator after it is not (#547).
    const sign = beside === '??' || beside === SIGNED_OPERAND ? SIGNED_OPERAND : SIGN;
    // Unary minus binds looser than ^: -2^2 is -(2^2).
    if (t.t === 'op' && t.value === '-') {
      this.next();
      const arg = this.expr(MINUS_PREC, depth + 1, sign);
      return this.node({ kind: 'neg', arg, span: join(t.span, arg.span) }, arg);
    }
    if (t.t === 'op' && t.value === '+') { this.next(); return this.expr(MINUS_PREC, depth + 1, sign); }
    return this.primary(depth);
  }
  /**
   * An atom followed by any field accesses `e.a.b` (#298) and indexes `e[i]` (#406). Like ".", a
   * "[" reads an element only on the same line: on the next line it starts an array literal.
   */
  private primary(depth: number): Expr {
    let e = this.atom(depth);
    for (;;) {
      if (isOp(this.peek(), '.')) {
        this.next();
        const name = this.next();
        if (name.t !== 'name') throw new ParseError('expected a field name after "."', name.span);
        e = this.node({ kind: 'field', of: e, name: name.value, nameSpan: name.span, span: join(e.span, name.span) }, e);
      } else if (isOp(this.peek(), '[')) {
        const open = this.next();
        if (isOp(this.peek(), ']')) throw new ParseError('expected an index between "[" and "]", such as xs[0]', join(open.span, this.peek().span));
        const index = this.bracketed(() => this.expr(0, depth + 1));
        const close = this.next();
        if (!isOp(close, ']')) throw new ParseError(close.t === 'eof' ? `missing "]" for the index${this.opened(open.span)}` : 'expected "]" after the index', close.span);
        e = this.node({ kind: 'index', of: e, index, span: join(e.span, close.span) }, e, index);
      } else return e;
    }
  }
  private atom(depth: number): Expr {
    const t = this.next();
    if (t.t === 'str') return { kind: 'str', value: t.value, span: t.span };
    if (t.t === 'num') return { kind: 'num', value: t.value, span: t.span };
    if (t.t === 'bad') throw new ParseError(t.message, t.span);
    if (t.t === 'op' && t.value === '(') {
      const inner = this.bracketed(() => this.expr(0, depth + 1));
      this.expectOp(')');
      return inner;
    }
    if (t.t === 'op' && t.value === '{') return this.bracketed(() => parseBlock(this, t, depth));
    if (t.t === 'op' && t.value === '[') return this.bracketed(() => this.array(t, depth));
    if (t.t === 'name' && t.value === 'for') return parseFor(this, t, depth);
    if (t.t === 'name' && (t.value === 'fold' || t.value === 'scan') && startsLoop(this)) return parseLoop(this, t, t.value, depth);
    // `if E then E else E` (#222). `if(…)` with a comma at its top level stays the call form.
    if (t.t === 'name' && t.value === 'if' && !this.ifCall()) return this.ifThenElse(t, depth);
    if (t.t === 'name') {
      // A qualified call names a module export. Plain a.b stays a record read.
      const member = isOp(this.peek(), '.') ? this.at(this.pos + 1) : undefined;
      if (member?.t === 'name' && isOp(this.at(this.pos + 2), '(')) {
        if (RESERVED.has(t.value)) throw new ParseError(`"${t.value}" is a reserved word`, t.span);
        this.pos += 2;
        return this.call(`${t.value}.${member.value}`, t.span, depth, t.value);
      }
      this.continueIf(n => isOp(n, '('));
      const after = this.peek();
      if (after.t === 'op' && after.value === '(') return this.call(t.value, t.span, depth);
      if (t.value === 'none') return { kind: 'none', span: t.span };
      if (RESERVED.has(t.value)) throw new ParseError(`"${t.value}" is a reserved word`, t.span);
      return { kind: 'ref', name: t.value, span: t.span };
    }
    if (t.t === 'nl' || t.t === 'eof') throw new ParseError('the expression is incomplete', t.span);
    throw new ParseError(`unexpected "${t.value}"`, t.span);
  }
  private call(name: string, start: Span, depth: number, module?: string): Expr {
    this.next();
    const written: Expr[] = [];
    if (!isOp(this.peek(), ')')) {
      for (;;) {
        written.push(this.bracketed(() => this.expr(0, depth + 1)));
        if (!isOp(this.peek(), ',')) break;
        this.next();
      }
    }
    const close = this.expectOp(')');
    const { fn, args, qualifier, authored, moduleKeys } = resolveModuleCall(this.context.calculators, name, written, module, start);
    if (fn === 'if') {
      if (args.length < 3 || args.length % 2 !== 1) throw new ParseError('if needs an odd number of arguments, at least 3 (including otherwise)', join(start, close.span));
      return this.node({ kind: 'if', args, span: join(start, close.span) }, ...args);
    }
    if (RESERVED.has(fn)) throw new ParseError(`"${fn}" is a reserved word`, start);
    const span = join(start, close.span);
    const line = this.lineOf(span), { locale } = this.context;
    return this.node({ kind: 'call', fn, args, span, ...(moduleKeys ? { moduleKeys } : {}), ...(authored ? { authored } : {}), ...(qualifier ? { qualifier } : {}), ...(fn === 'text' && locale !== undefined ? { locale } : {}), ...(line !== undefined ? { site: this.context.module ?? line } : {}) }, ...args);
  }
  /** After `if`: true for the call form `if(c, a, b)`, a `(` (on this line or the next) whose top level has a comma (#222). */
  ifCall(): boolean {
    let k = this.past();
    if (!isOp(this.at(k), '(')) return false;
    if (isOp(this.at(k + 1), ')')) return true; // `if()` keeps the call form's arity message
    for (let depth = 0; this.at(k).t !== 'eof'; k++) {
      const t = this.at(k);
      if (isOp(t, '(') || isOp(t, '{') || isOp(t, '[')) depth++;
      else if (isOp(t, ')') || isOp(t, '}') || isOp(t, ']')) { if (--depth === 0) return false; }
      else if (depth === 1 && isOp(t, ',')) return true;
    }
    return false;
  }
  /**
   * `then = …` or `else = …` read as part of an unfinished `if` (#361 continues it onto the next
   * line): say that the word is reserved and which `if` took it, rather than "unexpected "="".
   */
  private notDefinition(token: Token, start: Token): void {
    if (!isOp(this.peek(), '=') || token.t !== 'name') return;
    const word = token;
    throw new ParseError(`"${word.value}" is a reserved word, so "${word.value} = …" can't define it; it was read as the ${word.value} of the if${this.onLine(start.span)}, which has no ${word.value} branch yet`, word.span);
  }
  /** The document line of a place in the block, when the host gave the block's line. */
  lineOf(at: Span): number | undefined { const { firstLine } = this.context; return firstLine === undefined ? undefined : firstLine + at.line - 1; }
  /** " on line 7", in the document when the host gave the block's line (#772); nothing in an expression of its own, whose lines the reader can't look up. */
  private onLine(at: Span): string { const line = this.lineOf(at); return line === undefined ? '' : ` on line ${line}`; }
  /** The same for the bracket at `at` that is never closed. */
  opened(at: Span): string { const line = this.onLine(at); return line && ` opened${line}`; }
  /**
   * `if E then E else E` (#222); `if` has been read. `then` and `else` are reserved words, like
   * `if`. The else-branch extends to the end of the expression.
   * An `else if` chain is one multi-branch `if`, as `if(c1, a, c2, b, d)`.
   * `first`: the first condition, when the caller has already read it (a `for` body, #396).
   */
  ifThenElse(start: Token, depth: number, first?: Expr): Expr {
    // An `else if` chain is read in a loop, not by recursion, so its length isn't bounded by the
    // nesting limit: it is one flat multi-branch if, as `if(c1, a, c2, b, d)` (#363 review).
    const args: Expr[] = [];
    for (;;) {
      const open = this.peek();
      const cond = first ?? this.bracketed(() => this.expr(0, depth + 1));
      first = undefined;
      this.continueIf(n => isWord(n, 'then'));
      const then = this.next();
      if (!isWord(then, 'then')) {
        // `if(c)` without `then` may be a call form missing its branches.
        const call = isOp(open, '(') ? ', or if(condition, a, b)' : '';
        throw new ParseError(`expected "then" after the condition: if condition then a else b${call}`, then.span);
      }
      this.notDefinition(then, start);
      const yes = this.expr(0, depth + 1);
      this.continueIf(n => isWord(n, 'else'));
      if (!isWord(this.peek(), 'else') && this.skips) {
        // In a for body, a missing else leaves the element out; checkSkips allows it only at the end (#396).
        args.push(cond, yes, { kind: 'skip', span: { ...yes.span, start: yes.span.end } });
        return this.node({ kind: 'if', args, span: join(start.span, yes.span) }, ...args);
      }
      const otherwise = this.next();
      if (!isWord(otherwise, 'else')) throw new ParseError('expected "else": an if needs both branches, if condition then a else b', otherwise.span);
      this.notDefinition(otherwise, start);
      args.push(cond, yes);
      this.continueLine();
      const before = this.pos;
      if (isWord(this.peek(), 'if')) {
        this.next();
        if (!this.ifCall()) continue;
        this.pos = before;
      }
      // Only a direct `else if … then` joins the chain. A parenthesized or call-form if after `else`
      // stays a nested node, so it costs the steps it costs when written as a nested call (#363 review).
      const no = this.expr(0, depth + 1);
      args.push(no);
      return this.node({ kind: 'if', args, span: join(start.span, no.span) }, ...args);
    }
  }
  /**
   * `[a, b, c]` (#376); `[` has been read. Newlines inside are spaces (the lexer drops them).
   * `[]` is the empty array (#388), which fits wherever any array does.
   */
  private array(open: Token, depth: number): Expr {
    if (isOp(this.peek(), ']')) return this.node({ kind: 'array', items: [], span: join(open.span, this.next().span) });
    const items: Expr[] = [];
    for (;;) {
      items.push(this.expr(0, depth + 1));
      const sep = this.next();
      if (isOp(sep, ']')) return this.node({ kind: 'array', items, span: join(open.span, sep.span) }, ...items);
      if (!isOp(sep, ',')) throw new ParseError(sep.t === 'eof' ? `missing "]" for the array${this.opened(open.span)}` : 'expected "," or "]" in the array', sep.span);
      if (isOp(this.peek(), ']')) return this.node({ kind: 'array', items, span: join(open.span, this.next().span) }, ...items);
    }
  }
}
