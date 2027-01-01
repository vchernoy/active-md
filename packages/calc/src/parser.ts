import { sameInput, checkedValue, inputKey, inputMembers } from './record-input.js';
import { parseConstraint, startsConstraint, constraintType, checkConstraint, formatDomain, replaceLists, type InputConstraint, type ListConstraint, type WrittenConstraint } from './input-constraints.js';
import { inputTemplate, type InputTemplate } from './input-template.js';
import { growingProgram, MAX_NESTING, nesting, simplifyExpression, simplifyProgram } from './simplify.js';
import { checkIndexes, checkLengths } from './lengths.js';
import { Budget, pageStepsUsed, evaluateArray, evaluateDisplay, evaluateExpr } from './evaluate.js';
import { allowsModuleName, ARRAY_FUNCTIONS, arrayFunction, builtin, constant, MAX_ARRAY_LENGTH, RESERVED, takes, wrongCount } from './builtins.js';
import { tokenize, type Token } from './lexer.js';
import { DEFAULT_LIMITS, MAX_ASSERT_MESSAGE, MAX_DOMAIN_VALUES, MAX_CONSTRAINT_VALUES, MAX_ARRAY_INPUT_LENGTH, MAX_ARRAY_INPUT_TOTAL, MAX_STRING_BYTES, type ArrayCell, type ArrayInput, type ArrayNormalizer, type ArrayType, type Definition, type Diagnostic, type Expr, type InputArray, type InputRecord, type Limits, type LocalDefinition, type CalculatorHelper, type CalculatorLiteral, type Calculator, type ModuleCalls, type NameInfo, type Program, type Range, type RecordField, type RecordInput, type Result, type Shape, type Signature, type Span, type UserFunction } from './types.js';
import { refine, sameShape, arrayExtras, arrayType, asNumber, isArrayType, isArrays, isRows, countNodes, fieldsOf, literalLength, MAX_FIELDS, MAX_RESOLVED_NODES, lineNote, linePlace, resolveRecords, toExpr, tooManyFields, UNREAD, type BlockLines, type DocTypes, type Resolved, type Type } from './records.js';
import { inferFunction, type Signatures } from './infer.js';
import { keepAnalysis, mentionsNone, missingIn, MissingAnalysis, PRESENT } from './missing.js';
import { suggestion } from './suggest.js';
import { ARRAY_PATTERN_HINT, arrayPatternClose, bindsName, isPlaceholder, patternClose, patternDefinitions, patternNames, placeholder, PLACEHOLDER, readRecordPattern, type PatternField, type PatternReader, type RecordPattern } from './patterns.js';

type Raw =
  /** `cell`: set for an array input (#86), whose default is an array literal; its uses read the input through it. */
  /** `domain` (#566): `in [10, 15, 20]` or `in name`, an array of constants, instead of a range. */
  | { kind: 'input'; name: string; nameSpan: Span; default: Expr; range?: { min: Expr; max: Expr }; domain?: Expr; text?: true; span: Span; cell?: ArrayCell; constraint?: WrittenConstraint; template?: InputTemplate }
  /** `record`: the record-valued name this numeric field belongs to (#298). */
  /** `checked`: a name of a top-level pattern that also carries checks of its placeholder fields (#818). */
  | { kind: 'value'; name: string; nameSpan: Span; expr: Expr; span: Span; record?: string; string?: true; binding?: CalculatorLiteral; checked?: true }
  /** `signature`: the function's inferred types (#316), set once its records check. */
  /** `patternNames`: where the names of its parameter patterns are written (#809), which are its body's first locals. */
  | { kind: 'function'; name: string; nameSpan: Span; params: string[]; paramSpans: Span[]; body: Expr; span: Span; signature?: Signature; declaredParams?: readonly CalculatorLiteral[]; memberCount?: number; patternNames?: readonly Span[] }
  /** A record-valued name (#298). Its numeric fields follow it as `value` statements named `name.field…`. */
  | { kind: 'record'; name: string; nameSpan: Span; span: Span; shape: Shape; nested: [string, Shape][] }
  /** An array-valued name (#376): not a definition; every use reads `expr` in place. */
  /** `record`: an array field of that document record (CALC-NESTED milestone 4b), named `record.field`. */
  | { kind: 'array'; name: string; nameSpan: Span; span: Span; expr: Expr; cell: ArrayCell; rows?: Shape; strings?: true; empty?: true; of?: ArrayType; record?: string }
  /** A statement that failed to parse but clearly defines `name`; the name exists, as an error. */
  | { kind: 'broken'; name: string; nameSpan: Span; error: Diagnostic; /** The problems after the first one, reported right after it (#844). */ more?: readonly Diagnostic[]; function?: true; array?: true }
  /**
   * `assert expr` or `assert expr, "message"` (#553, #595): checked during analysis, never evaluated for
   * readers. It defines no name: `name` is a private key no document name can spell, `nameSpan` the
   * `assert` keyword.
   */
  | { kind: 'assert'; name: string; nameSpan: Span; expr: Expr; message?: string; span: Span; failed?: true };

/** `resumeAt`: the token to look for the statement's end from, when it is not the one at `span`. */
class ParseError extends Error { constructor(message: string, readonly span: Span, readonly resumeAt?: Token) { super(message); } }

/** `in` (#423) is a comparison: it binds like `==` and, like the others, can't be chained. */
const BIN_PREC: Record<string, number> = { or: 1, and: 2, in: 4, '==': 4, '!=': 4, '<': 4, '<=': 4, '>': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6, '^': 8 };
const comparisons = new Set(['==', '!=', '<', '<=', '>', '>=', 'in']);
/** `with` binds below arithmetic and above comparisons (#323): `y with z == w` is `(y with z) == w`. */
const WITH_PREC = 4.5;

/**
 * How tightly a unary minus reads its operand: looser than `^`, as tightly as the right side of `*`.
 */
const MINUS_PREC = 7;
/** Above every operator: only one operand, with its sign, is read after `??` (#547). */
const OPERAND_PREC = 9;
/** The operator to the left of an operand, as the error about `??` names it (#547). */
type Beside = string | undefined;
/** Not a binary operator but a sign: of any operand, or of an operand of `??` (no operator is spelled this way). */
const SIGN = 'sign', SIGNED_OPERAND = '?? sign';
/**
 * `??` next to another operator (#547). `a ?? 0 + 10` reads as `a ?? (0 + 10)` in other languages and as
 * `(a ?? 0) + 10` to most authors, so neither is guessed: the error is at the second operator.
 */
function mixedCoalesce(left: string, right: string, span: Span): ParseError {
  if (left === 'with' || right === 'with') return new ParseError('"??" gives a number, so it can\'t be next to "with"; use it inside the record, such as { n: x ?? 0 }', span);
  const [a, b] = left === 'not' ? ['not (a ?? b)', '(not a) ?? b'] : right === 'not' ? ['a ?? (not b)', undefined]
    : left === '??' ? [`(a ?? b) ${right} c`, `a ?? (b ${right} c)`] : [`a ${left} (b ?? c)`, `(a ${left} b) ?? c`];
  return new ParseError(`"??" next to "${left === '??' ? right : left}" needs parentheses: write ${a}${b ? ` or ${b}` : ''}`, span);
}

/** Pratt parser over one statement's tokens. */
/** A token that continues a complete expression after a newline (#361): a binary operator or `with`. */
function infix(t: Token): boolean { return (t.t === 'op' || t.t === 'name') && (Object.hasOwn(BIN_PREC, t.value) || t.value === 'with' || t.value === '??'); }
/** A token that could also start a statement, so reading the newline before it as a space may surprise (#361). */
function canStart(t: Token): boolean {
  if (t.t === 'num' || t.t === 'str') return true;
  if (t.t === 'name') return !['with', 'and', 'or', 'in', 'then', 'else'].includes(t.value);
  return t.t === 'op' && ['(', '-', '+', '{'].includes(t.value);
}

/**
 * The error for a token that can't continue the statement (`where`: "after the expression", …).
 * A token the lexer already rejected keeps its own message, such as `unexpected character "≤"`
 * (#635); a string or the end of the line is named instead of printing an empty `""`.
 */
function unexpectedToken(t: Token, where: string): ParseError {
  if (t.t === 'bad') return new ParseError(t.message, t.span);
  const what = t.t === 'op' || t.t === 'name' ? `"${t.value}"` : t.t === 'num' ? `"${String(t.value)}"` : t.t === 'sep' ? '";"' : t.t === 'str' ? 'string' : 'end of the line';
  return new ParseError(`unexpected ${what} ${where}`, t.span);
}

const SKIP_HERE = 'if needs else here; an element can be skipped only by the result of the for body';
/**
 * Reject a skip (an `if` with no else in a `for` body, #396) anywhere but the body's result: the
 * body itself, a block's result, or the else-branch of an `if` that is itself the result. Nothing
 * else can leave the element out, since the value would be used.
 */
function checkSkips(e: Expr, tail: boolean): void {
  switch (e.kind) {
    case 'skip': if (!tail) throw new ParseError(SKIP_HERE, e.span); return;
    case 'if': {
      const last = e.args.length - 1;
      if (!tail && e.args[last]!.kind === 'skip') throw new ParseError(SKIP_HERE, e.span);
      e.args.forEach((a, i) => checkSkips(a, tail && i === last));
      return;
    }
    case 'block': for (const d of e.defs) checkSkips(d.expr, false); checkSkips(e.result, tail); return;
    // A nested for checked its own body; only its source and filter belong to this one.
    case 'for': checkSkips(e.source, false); if (e.filter) checkSkips(e.filter, false); return;
    // A loop's body is read with skipping off (#451); its initial value and source belong to this one.
    case 'loop': checkSkips(e.init, false); checkSkips(e.over, false); return;
    case 'str': case 'num': case 'none': case 'ref': case 'arrayRef': return;
    case 'coalesce': checkSkips(e.left, false); checkSkips(e.right, false); return;
    case 'neg': case 'not': checkSkips(e.arg, false); return;
    case 'bin': checkSkips(e.left, false); checkSkips(e.right, false); return;
    case 'call': for (const a of e.args) checkSkips(a, false); return;
    case 'record': for (const f of e.fields) checkSkips(f.expr, false); return;
    case 'field': checkSkips(e.of, false); return;
    case 'index': checkSkips(e.of, false); checkSkips(e.index, false); return;
    case 'with': checkSkips(e.base, false); checkSkips(e.rec, false); return;
    case 'array': for (const item of e.items) checkSkips(item, false); return;
  }
}

class ExprParser {
  private p = 0;
  /** Above 0 while a `for` body is read: there an `if` may leave out else to skip the element (#396). */
  private forBodies = 0;
  /** Height of every node built so far. Left-associative chains grow the tree without recursing, so recursion depth alone doesn't bound it. */
  private heights = new WeakMap<Expr, number>();
  /**
   * True while an input's default is read (#423): there `in` starts the range, as in
   * `input x = 5 in 0..10`, so it ends the expression. Brackets clear it, so `(e in xs)` still works.
   */
  private noIn = false;
  /**
   * `firstLine`: the document line of the block's first line; calls then record their document line (#286).
   * `locale`: the host's, kept on each `text` call (#551).
   * `module`: the host's module this is in; calls then record it instead of a line (#783).
   */
  constructor(private tokens: Token[], readonly maxDepth: number, private firstLine?: number, readonly calculators?: ModuleCalls, readonly locale?: string, readonly module?: string) {}
  peek(): Token { return this.tokens[this.p]!; }
  next(): Token { return this.tokens[this.p++]!; }
  /** Record a new node's height and reject trees deeper than the limit, so later recursive walks stay bounded. */
  private node<E extends Expr>(e: E, ...children: Expr[]): E {
    const h = 1 + Math.max(0, ...children.map(c => this.heights.get(c) ?? 1));
    if (h > this.maxDepth) throw new ParseError('expression is nested too deeply', e.span);
    this.heights.set(e, h);
    return e;
  }
  atEnd(): boolean { const t = this.peek(); return t.t === 'nl' || t.t === 'eof'; }
  /** Where a statement may end: a newline, `;` or the end of the text. */
  atStatementEnd(): boolean { const t = this.peek(); return t.t === 'nl' || t.t === 'sep' || t.t === 'eof'; }
  prev(): Token { return this.tokens[this.p - 1]!; }
  get pos(): number { return this.p; }
  set pos(k: number) { this.p = k; }
  /**
   * Newlines this parser read as spaces (#361) before a token that could also start a statement.
   * `next` is the token's index. An error near one gets a hint to end the line with ";".
   */
  readonly glued: { before: Span; next: number }[] = [];
  /** The index of the first token at or after `k` that isn't a newline. */
  past(k = this.p): number { while (this.tokens[k]!.t === 'nl') k++; return k; }
  /** Read newlines here as spaces (#361): the statement continues. */
  continueLine(): void {
    if (this.peek().t !== 'nl') return;
    const k = this.past();
    if (this.p > 0 && canStart(this.tokens[k]!)) this.glued.push({ before: this.tokens[this.p - 1]!.span, next: k });
    this.p = k;
  }
  /** Continue across newlines when the token after them satisfies `test`, as a statement goes on as long as it can. */
  continueIf(test: (t: Token) => boolean): void { if (this.peek().t === 'nl' && test(this.tokens[this.past()]!)) this.continueLine(); }
  /** True when a destructuring `{ … } =` starts here (#357): `{`, its matching `}`, then `=`. */
  atPattern(): boolean {
    const close = patternClose(this.tokens, this.p);
    return close >= 0 && this.isOp(this.tokens[this.past(close + 1)]!, '=');
  }
  /** True when an array pattern `[ … ] =` starts here (#844). */
  atArrayPattern(): boolean {
    const close = arrayPatternClose(this.tokens, this.p);
    return close >= 0 && this.isOp(this.tokens[this.past(close + 1)]!, '=');
  }
  /**
   * Where a name is expected (a loop element, a parameter), `[ … ]` is an array pattern: say it is not supported (#844).
   * After a statement's pattern, parsing resumes past its `=` and the start of its right side, which can be on later lines;
   * when the right side is missing, the statement on the next line is kept.
   */
  rejectArrayPattern(): void {
    const close = arrayPatternClose(this.tokens, this.p);
    if (close < 0) return;
    const equals = this.past(close + 1);
    let resumeAt: Token | undefined;
    if (this.isOp(this.tokens[equals]!, '=')) {
      const value = this.past(equals + 1);
      resumeAt = this.tokens[value > equals + 1 && this.startsStatement(value) ? equals + 1 : value];
    }
    throw new ParseError(ARRAY_PATTERN_HINT, join(this.peek().span, this.tokens[close]!.span), resumeAt);
  }
  /** True when the tokens at `k` read as a statement of their own, not as an expression: `name =`, `{ … } =`, `input`, `fn`, `module`, `assert`. */
  private startsStatement(k: number): boolean {
    const t = this.tokens[k]!;
    const defines = (last: number): boolean => this.isOp(this.tokens[this.past(last + 1)]!, '=');
    if (t.t === 'name') return defines(k) || t.value === 'input' || t.value === 'fn' || t.value === 'assert' || (t.value === 'module' && this.tokens[k + 1]!.t === 'name');
    const close = Math.max(patternClose(this.tokens, k), arrayPatternClose(this.tokens, k));
    return close >= 0 && defines(close);
  }
  /** What patterns.ts reads a pattern with: this parser's tokens, errors and name rules. */
  private readonly patterns: PatternReader = {
    peek: () => this.peek(),
    next: () => this.next(),
    fail: (message, span) => { throw new ParseError(message, span); },
    checkName,
  };
  /** A record pattern `{ x, y: name, … }` (#357, #809), at `{`, with nothing after it. */
  recordPattern(): RecordPattern { return readRecordPattern(this.patterns); }
  /** `{ x, y: name, … } = expr` (#357), at `{`: the pattern, and the expression its names read. */
  destructure(depth: number): { pattern: RecordPattern; expr: Expr } {
    const pattern = readRecordPattern(this.patterns);
    if (!bindsName(pattern)) throw new ParseError('the pattern defines no names', join(pattern.open, pattern.close));
    this.continueLine();
    this.expectOp('=');
    this.continueLine();
    if (this.atStatementEnd() || this.isOp(this.peek(), '}')) throw new ParseError('the expression is incomplete', this.peek().span);
    return { pattern, expr: this.expr(0, depth + 1) };
  }
  /** `of.field`, read by a destructured name (#357), positioned at the field in the pattern. */
  fieldOf(of: Expr, f: PatternField): Expr {
    return this.node({ kind: 'field', of, name: f.field, nameSpan: f.fieldSpan, span: f.fieldSpan }, of);
  }
  /** `result` with `checks` as hidden locals before it (#818): they are type-checked, never read. */
  withChecks(checks: LocalDefinition[], result: Expr): Expr { return this.node({ kind: 'block', defs: checks, result, span: result.span }, ...checks.map(d => d.expr), result); }
  /** A function body that is a single expression, as a block with no definitions (#356). */
  asBlock(result: Expr): Expr { return this.node({ kind: 'block', defs: [], result, span: result.span }, result); }
  expectOp(value: string): Token {
    const t = this.next();
    if (t.t !== 'op' || t.value !== value) throw new ParseError(`expected "${value}"`, t.span);
    return t;
  }
  /** An input's default (#423): an expression that stops before a top-level `in`, which starts its range. */
  beforeIn(): Expr {
    this.noIn = true;
    try { return this.expr(); } finally { this.noIn = false; }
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
        if (this.isWord(this.tokens[k]!, 'not') && this.tokens[k + 1]!.t === 'nl'
          && this.isWord(this.tokens[this.past(k + 1)]!, 'in')) this.p = k;
        else if (infix(this.tokens[k]!) || (this.isWord(this.tokens[k]!, 'not') && this.isWord(this.tokens[k + 1]!, 'in'))) this.continueLine();
      }
      const t = this.peek();
      if (this.isOp(t, '??')) {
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
      if (this.isWord(t, 'not') && this.tokens[this.p + 1]!.t === 'nl') {
        const next = this.past(this.p + 1);
        if (this.isWord(this.tokens[next]!, 'in'))
          throw new ParseError('write "not in" on one line', t.span, this.tokens[next]);
      }
      const notIn = this.isWord(t, 'not') && this.isWord(this.tokens[this.p + 1]!, 'in');
      if (t.t !== 'op' && t.t !== 'name') break;
      if (!notIn && !Object.hasOwn(BIN_PREC, t.value)) break;
      const prec = notIn ? BIN_PREC.in! : BIN_PREC[t.value]!;
      if (prec < minPrec) break;
      if (this.noIn && (notIn || this.isWord(t, 'in'))) break;
      // `a ?? -b ^ 2`: the minus is only a sign on the operand of `??`.
      if (coalesced || beside === SIGNED_OPERAND) throw mixedCoalesce('??', notIn ? 'not in' : t.value, t.span);
      if ((notIn || comparisons.has(t.value)) && compared)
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
      if (comparisons.has(t.value)) compared = true;
      // ^ is right-associative; the others are left-associative.
      // A comparison's right side includes `with` (#323), which binds tighter.
      const right = this.expr(t.value === '^' ? prec : comparisons.has(t.value) ? WITH_PREC : prec + 1, depth + 1, t.value);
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
      if (this.isOp(this.peek(), '.')) {
        this.next();
        const name = this.next();
        if (name.t !== 'name') throw new ParseError('expected a field name after "."', name.span);
        e = this.node({ kind: 'field', of: e, name: name.value, nameSpan: name.span, span: join(e.span, name.span) }, e);
      } else if (this.isOp(this.peek(), '[')) {
        const open = this.next();
        if (this.isOp(this.peek(), ']')) throw new ParseError('expected an index between "[" and "]", such as xs[0]', join(open.span, this.peek().span));
        const index = this.bracketed(() => this.expr(0, depth + 1));
        const close = this.next();
        if (!this.isOp(close, ']')) throw new ParseError(close.t === 'eof' ? `missing "]" for the index${this.opened(open.span)}` : 'expected "]" after the index', close.span);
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
    if (t.t === 'op' && t.value === '{') return this.bracketed(() => this.block(t, depth));
    if (t.t === 'op' && t.value === '[') return this.bracketed(() => this.array(t, depth));
    if (t.t === 'name' && t.value === 'for') return this.comprehension(t, depth);
    // `fold s = init for x in xs do e` and `scan …` (#451): only before `name =` or a record pattern
    // and `=` (#809), so both stay ordinary names elsewhere.
    if (t.t === 'name' && (t.value === 'fold' || t.value === 'scan')) {
      const close = patternClose(this.tokens, this.p);
      const array = arrayPatternClose(this.tokens, this.p); // `fold [s, t] = …` gets the array-pattern hint (#844)
      if ((this.peek().t === 'name' && this.isOp(this.tokens[this.p + 1]!, '=')) || (close >= 0 && this.isOp(this.tokens[close + 1]!, '=')) || (array >= 0 && this.isOp(this.tokens[array + 1]!, '=')))
        return this.loop(t, t.value, depth);
    }
    // `if E then E else E` (#222). `if(…)` with a comma at its top level stays the call form.
    if (t.t === 'name' && t.value === 'if' && !this.ifCall()) return this.ifThenElse(t, depth);
    if (t.t === 'name') {
      // A qualified call names a module export. Plain a.b stays a record read.
      const member = this.tokens[this.p + 1];
      if (this.isOp(this.peek(), '.') && member?.t === 'name' && this.isOp(this.tokens[this.p + 2]!, '(')) {
        if (RESERVED.has(t.value)) throw new ParseError(`"${t.value}" is a reserved word`, t.span);
        this.p += 2;
        return this.call(`${t.value}.${member.value}`, t.span, depth, t.value);
      }
      this.continueIf(n => this.isOp(n, '('));
      const after = this.peek();
      if (after.t === 'op' && after.value === '(') return this.call(t.value, t.span, depth);
      if (t.value === 'none') return { kind: 'none', span: t.span };
      if (RESERVED.has(t.value)) throw new ParseError(`"${t.value}" is a reserved word`, t.span);
      return { kind: 'ref', name: t.value, span: t.span };
    }
    if (t.t === 'nl' || t.t === 'eof') throw new ParseError('the expression is incomplete', t.span);
    throw new ParseError(`unexpected "${t.value}"`, t.span);
  }
  private call(fn: string, start: Span, depth: number, qualifier?: string): Expr {
    this.next();
    let args: Expr[] = [];
    if (!(this.peek().t === 'op' && (this.peek() as { value: string }).value === ')')) {
      for (;;) {
        args.push(this.bracketed(() => this.expr(0, depth + 1)));
        const sep = this.peek();
        if (sep.t === 'op' && sep.value === ',') { this.next(); continue; }
        break;
      }
    }
    const close = this.expectOp(')');
    let authored: { name: string; hidden: number } | undefined;
    if (qualifier) {
      const instance = this.calculators?.get(qualifier);
      const helper = instance?.helpers?.get(fn.slice(qualifier.length + 1));
      if (instance && helper) {
        if (args.length !== helper.arity) throw new ParseError(`${fn} takes ${helper.arity} arguments, got ${args.length}`, start);
        const captures = helper.inputs.map((input): Expr => {
          const name = instance.defaults.get(input);
          if (typeof name !== 'string') throw new ParseError(`${fn} requires a binding for "${input}"`, start);
          return { kind: 'ref', name, span: start };
        });
        authored = { name: fn, hidden: captures.length };
        fn = helper.fn;
        args = [...captures, ...args];
      }
    }
    // Literal fields are known now. Delay projection of other records until analysis.
    let moduleKeys: string[] | undefined;
    const calculator = this.calculators?.get(fn);
    if (calculator) {
      const { defaults, target } = calculator;
      const overrides = args[0];
      if (args.length > 1) throw new ParseError(`${fn} accepts one record or no arguments`, args[1]!.span);
      if (overrides && overrides.kind !== 'record') {
        moduleKeys = [...defaults.keys()];
        args = [overrides, ...calculatorArgs(defaults, new Map(), start)];
      } else {
        const values = new Map<string, Expr>();
        for (const field of overrides?.fields ?? []) {
          if (!defaults.has(field.name)) throw new ParseError(`unknown input "${field.name}" of module "${fn}"`, field.nameSpan);
          values.set(field.name, field.expr);
        }
        args = calculatorArgs(defaults, values, start);
      }
      if (target !== fn) {
        qualifier = fn;
        fn = target;
      }
    }
    if (fn === 'if') {
      if (args.length < 3 || args.length % 2 !== 1) throw new ParseError('if needs an odd number of arguments, at least 3 (including otherwise)', join(start, close.span));
      return this.node({ kind: 'if', args, span: join(start, close.span) }, ...args);
    }
    if (RESERVED.has(fn)) throw new ParseError(`"${fn}" is a reserved word`, start);
    const span = join(start, close.span);
    return this.node({ kind: 'call', fn, args, span, ...(moduleKeys ? { moduleKeys } : {}), ...(authored ? { authored } : {}), ...(qualifier ? { qualifier } : {}), ...(fn === 'text' && this.locale !== undefined ? { locale: this.locale } : {}), ...(this.firstLine !== undefined ? { site: this.module ?? this.firstLine + span.line - 1 } : {}) }, ...args);
  }
  isOp(t: Token, value: string): boolean { return t.t === 'op' && t.value === value; }
  private isWord(t: Token, value: string): boolean { return t.t === 'name' && t.value === value; }
  /** After `if`: true for the call form `if(c, a, b)`, a `(` (on this line or the next) whose top level has a comma (#222). */
  private ifCall(): boolean {
    let k = this.past();
    if (!this.isOp(this.tokens[k]!, '(')) return false;
    if (this.isOp(this.tokens[k + 1]!, ')')) return true; // `if()` keeps the call form's arity message
    for (let depth = 0; this.tokens[k]!.t !== 'eof'; k++) {
      const t = this.tokens[k]!;
      if (this.isOp(t, '(') || this.isOp(t, '{') || this.isOp(t, '[')) depth++;
      else if (this.isOp(t, ')') || this.isOp(t, '}') || this.isOp(t, ']')) { if (--depth === 0) return false; }
      else if (depth === 1 && this.isOp(t, ',')) return true;
    }
    return false;
  }
  /**
   * `if E then E else E` (#222); `if` has been read. `then` and `else` are reserved words, like
   * `if`. The else-branch extends to the end of the expression.
   * An `else if` chain is one multi-branch `if`, as `if(c1, a, c2, b, d)`.
   */
  /**
   * `then = …` or `else = …` read as part of an unfinished `if` (#361 continues it onto the next
   * line): say that the word is reserved and which `if` took it, rather than "unexpected "="".
   */
  private notDefinition(token: Token, start: Token): void {
    if (!this.isOp(this.peek(), '=') || token.t !== 'name') return;
    const word = token;
    throw new ParseError(`"${word.value}" is a reserved word, so "${word.value} = …" can't define it; it was read as the ${word.value} of the if${this.onLine(start.span)}, which has no ${word.value} branch yet`, word.span);
  }
  /** " on line 7", in the document when the host gave the block's line (#772); nothing in an expression of its own, whose lines the reader can't look up. */
  private onLine(at: Span): string { return this.firstLine === undefined ? '' : ` on line ${this.firstLine + at.line - 1}`; }
  private opened(at: Span): string { const line = this.onLine(at); return line && ` opened${line}`; }
  /** `first`: the first condition, when the caller has already read it (a `for` body, #396). */
  private ifThenElse(start: Token, depth: number, first?: Expr): Expr {
    // An `else if` chain is read in a loop, not by recursion, so its length isn't bounded by the
    // nesting limit: it is one flat multi-branch if, as `if(c1, a, c2, b, d)` (#363 review).
    const args: Expr[] = [];
    for (;;) {
      const open = this.peek();
      const cond = first ?? this.bracketed(() => this.expr(0, depth + 1));
      first = undefined;
      this.continueIf(n => this.isWord(n, 'then'));
      const then = this.next();
      if (!this.isWord(then, 'then')) {
        // `if(c)` without `then` may be a call form missing its branches.
        const call = this.isOp(open, '(') ? ', or if(condition, a, b)' : '';
        throw new ParseError(`expected "then" after the condition: if condition then a else b${call}`, then.span);
      }
      this.notDefinition(then, start);
      const yes = this.expr(0, depth + 1);
      this.continueIf(n => this.isWord(n, 'else'));
      if (!this.isWord(this.peek(), 'else') && this.forBodies > 0) {
        // In a for body, a missing else leaves the element out; checkSkips allows it only at the end (#396).
        args.push(cond, yes, { kind: 'skip', span: { ...yes.span, start: yes.span.end } });
        return this.node({ kind: 'if', args, span: join(start.span, yes.span) }, ...args);
      }
      const otherwise = this.next();
      if (!this.isWord(otherwise, 'else')) throw new ParseError('expected "else": an if needs both branches, if condition then a else b', otherwise.span);
      this.notDefinition(otherwise, start);
      args.push(cond, yes);
      this.continueLine();
      const before = this.pos;
      if (this.isWord(this.peek(), 'if')) {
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
    if (this.isOp(this.peek(), ']')) return this.node({ kind: 'array', items: [], span: join(open.span, this.next().span) });
    const items: Expr[] = [];
    for (;;) {
      items.push(this.expr(0, depth + 1));
      const sep = this.next();
      if (this.isOp(sep, ']')) return this.node({ kind: 'array', items, span: join(open.span, sep.span) }, ...items);
      if (!this.isOp(sep, ',')) throw new ParseError(sep.t === 'eof' ? `missing "]" for the array${this.opened(open.span)}` : 'expected "," or "]" in the array', sep.span);
      if (this.isOp(this.peek(), ']')) return this.node({ kind: 'array', items, span: join(open.span, this.next().span) }, ...items);
    }
  }
  /**
   * `for x in A do E`, `for x in A { … }`, `for x in A if C then E` (#376, #396); `for` has been read. The body extends to
   * the end of the expression, like an else-branch.
   */
  private comprehension(start: Token, depth: number): Expr {
    this.continueLine();
    // `for { x, y } in A …` (#809): the element is a hidden name, and the pattern's names are locals
    // of the filter and the body.
    let pattern: RecordPattern | undefined;
    let name: { value: string; span: Span };
    if (this.isOp(this.peek(), '{')) {
      pattern = this.recordPattern();
      name = { value: `${UNREAD}item${this.p}`, span: join(pattern.open, pattern.close) };
    } else {
      this.rejectArrayPattern();
      const t = this.next();
      if (t.t !== 'name') throw new ParseError('expected a name or a pattern { … } after "for": for x in array do expression', t.span);
      // `for _ in A` (#818): the element is not read.
      if (t.value === PLACEHOLDER) name = { value: placeholder(t.span), span: t.span };
      else { checkName(t.value, t.span); name = t; }
    }
    const shown = pattern ? '{ … }' : name.value;
    this.continueIf(n => this.isWord(n, 'in'));
    const inWord = this.next();
    if (!this.isWord(inWord, 'in')) throw new ParseError(`expected "in" after "for ${shown}": for ${shown} in array do expression`, inWord.span);
    const source = this.expr(0, depth + 1);
    // The body follows "do", or starts right away with "{", "if" or "for" (#396): none of them can
    // continue an expression. A "{" right after "}" would be two blocks in a row, so it needs "do".
    const afterBrace = (): boolean => { const last = this.tokens[this.p - 1]; return !!last && last.t === 'op' && last.value === '}'; };
    const opens = (n: Token): boolean => this.isWord(n, 'do') || this.isWord(n, 'if') || this.isWord(n, 'for') || (this.isOp(n, '{') && !afterBrace());
    this.continueIf(opens);
    let filter: Expr | undefined;
    let doFilter: Span | undefined;
    /** A body `if c then …` whose condition was already read while looking for the 0.23.0 `if c do`. */
    let started: { token: Token; cond: Expr } | undefined;
    const next = this.peek();
    if (this.isWord(next, 'do')) this.next();
    else if (this.isWord(next, 'if')) {
      // `for x in a if c do e` is the 0.23.0 filter; `for x in a if c then e` is a body (#396). The
      // condition is read once either way: reading it again would double the work at every nested
      // level (#397 review). The call form `if(c, a, b)` is an ordinary body.
      const before = this.p;
      const token = this.next();
      if (this.ifCall()) this.p = before;
      else {
        const cond = this.expr(0, depth + 1);
        this.continueIf(n => this.isWord(n, 'do') || this.isWord(n, 'then'));
        if (this.isWord(this.peek(), 'do')) { filter = cond; doFilter = this.next().span; }
        else started = { token, cond };
      }
    } else if (!opens(next)) {
      throw new ParseError(this.isOp(next, '{')
        ? `expected "do": "{" right after "}" needs it, for ${shown} in array do { … }`
        : `expected "do": for ${shown} in array do expression, or for ${shown} in array { … }`, next.span);
    }
    this.forBodies++;
    let body: Expr;
    try { body = started ? this.ifThenElse(started.token, depth + 1, started.cond) : this.expr(0, depth + 1); }
    finally { this.forBodies--; }
    if (doFilter && this.isWord(this.peek(), 'else'))
      throw new ParseError('"else" doesn\'t follow "if … do"; write if condition then a else b', this.peek().span);
    checkSkips(body, true);
    if (filter) checkSkips(filter, false);
    checkSkips(source, false);
    if (pattern) {
      // The filter and the body each start with the pattern's names, read from the element. A body
      // that ends in `if` without `else` still leaves the element out: it is the block's result.
      const bind = (e: Expr): Expr => {
        const defs = patternDefinitions(pattern, { kind: 'ref', name: name.value, span: name.span }, name.span, (of, f) => this.fieldOf(of, f)).map(d => ({ ...d, binder: 'for' as const }));
        return this.node({ kind: 'block', defs, result: e, span: e.span }, ...defs.map(d => d.expr), e);
      };
      body = bind(body);
      if (filter) filter = bind(filter);
    }
    return this.node({ kind: 'for', name: name.value, nameSpan: name.span, source, ...(filter ? { filter } : {}), body, span: join(start.span, body.span), ...(doFilter ? { doFilter } : {}) }, source, ...(filter ? [filter] : []), body);
  }
  /**
   * `fold state = init for name in source do body` and `scan …` (#451); the keyword has been read
   * and is followed by `name =`. The body extends to the end of the expression, like a `for` body.
   */
  private loop(start: Token, mode: 'fold' | 'scan', depth: number): Expr {
    // The state and the element are each a name or a record pattern (#809); a pattern is a hidden
    // name whose names are the body's first locals. No name may be both state and element.
    const binder = (role: string, usage: string): { value: string; span: Span; pattern?: RecordPattern } => {
      if (this.isOp(this.peek(), '{')) {
        const pattern = this.recordPattern();
        // `fold { t: _ } = …` binds nothing the steps could read, like `fold _ = …` (#843).
        if (role === 'state' && !bindsName(pattern)) throw new ParseError(`the state is read by each step, so it needs a name: ${usage}`, join(pattern.open, pattern.close));
        return { value: `${UNREAD}${role}${this.p}`, span: join(pattern.open, pattern.close), pattern };
      }
      this.rejectArrayPattern();
      const t = this.next();
      if (t.t !== 'name') throw new ParseError(`expected a name or a pattern { … } after "${role === 'state' ? mode : 'for'}": ${usage}`, t.span);
      if (t.value === PLACEHOLDER) {
        if (role === 'state') throw new ParseError(`the state is read by each step, so it needs a name: ${usage}`, t.span);
        return { value: placeholder(t.span), span: t.span }; // `for _ in A` (#818)
      }
      checkName(t.value, t.span);
      return t;
    };
    const named = (b: { value: string; span: Span; pattern?: RecordPattern }): { name: string; nameSpan: Span }[] =>
      b.pattern ? patternDefinitions(b.pattern, { kind: 'num', value: 0, span: b.span }, b.span, of => of) : [{ name: b.value, nameSpan: b.span }];
    const state = binder('state', `${mode} s = initial for x in array do step`);
    const s = state.pattern ? '{ … }' : state.value;
    this.next(); // "="
    const init = this.expr(0, depth + 1);
    this.continueIf(n => this.isWord(n, 'for'));
    const forWord = this.next();
    if (!this.isWord(forWord, 'for'))
      throw new ParseError(`expected "for" after the initial value: ${mode} ${s} = initial for x in array do step`, forWord.span);
    this.continueLine();
    const name = binder('item', `${mode} ${s} = initial for x in array do step`);
    const x = name.pattern ? '{ … }' : name.value;
    const states = new Set(named(state).map(d => d.name));
    for (const d of named(name)) if (states.has(d.name))
      throw new ParseError(`the state and the element need different names${state.pattern || name.pattern ? `; "${d.name}" is in both` : ''}: ${mode} ${s} = initial for x in array do step`, d.nameSpan);
    this.continueIf(n => this.isWord(n, 'in'));
    const inWord = this.next();
    if (!this.isWord(inWord, 'in')) throw new ParseError(`expected "in" after "for ${x}": ${mode} ${s} = initial for ${x} in array do step`, inWord.span);
    const over = this.expr(0, depth + 1);
    this.continueIf(n => this.isWord(n, 'do'));
    const doWord = this.next();
    if (!this.isWord(doWord, 'do'))
      throw new ParseError(`expected "do" before the step: ${mode} ${s} = initial for ${x} in array do step`, doWord.span);
    // Every element gives a state, so an if in the body needs its else, even inside a for body (#451).
    const outer = this.forBodies;
    this.forBodies = 0;
    let body: Expr;
    try { body = this.expr(0, depth + 1); }
    finally { this.forBodies = outer; }
    checkSkips(init, false);
    checkSkips(over, false);
    const defs = [state, name].flatMap(b => b.pattern
      ? patternDefinitions(b.pattern, { kind: 'ref', name: b.value, span: b.span }, b.span, (of, f) => this.fieldOf(of, f)).map(d => ({ ...d, binder: mode }))
      : []);
    if (defs.length) body = this.node({ kind: 'block', defs, result: body, span: body.span }, ...defs.map(d => d.expr), body);
    return this.node({ kind: 'loop', mode, state: state.value, stateSpan: state.span, init, name: name.value, nameSpan: name.span, over, body, span: join(start.span, body.span) }, init, over, body);
  }
  /** `{ defs; result }` (#217). `{` has been read. */
  private block(open: Token, depth: number): Expr {
    const first = this.peek();
    if (this.isOp(first, '}')) throw new ParseError('an empty record has no fields', join(open.span, this.next().span));
    // A record may start on the next line: `{` newline `name:` (#298).
    let k = this.p;
    while (this.tokens[k]!.t === 'nl') k++;
    if (this.tokens[k]!.t === 'name' && this.isOp(this.tokens[this.past(k + 1)]!, ':')) return this.record(open, depth);
    const defs: LocalDefinition[] = [];
    let result: Expr | undefined;
    for (;;) {
      const t = this.peek();
      if (t.t === 'nl' || t.t === 'sep') { this.next(); continue; }
      if (t.t === 'eof') throw new ParseError(`missing "}" for the block${this.opened(open.span)}`, t.span);
      if (this.isOp(t, '}')) {
        const close = this.next();
        if (!result) {
          const last = defs[defs.length - 1];
          if (last) throw new ParseError(`a block must end with an expression; "${last.name} = …" is a definition`, last.span);
          throw new ParseError('a block must end with an expression', join(open.span, close.span));
        }
        return this.node({ kind: 'block', defs, result, span: join(open.span, close.span) }, ...defs.map(d => d.expr), result);
      }
      if (result) throw new ParseError('a block\'s result must be its last statement', t.span);
      if (t.t === 'name' && t.value === 'input') throw new ParseError('inputs are defined only at the top level of a calc block, not inside { }', t.span);
      if (t.t === 'name' && t.value === 'fn') throw new ParseError('functions are defined only at the top level of a calc block, not inside { }', t.span);
      if (this.atArrayPattern()) this.rejectArrayPattern();
      if (this.atPattern()) {
        // `{ x, y } = e` (#357): one local per name. A source that isn't a name is a hidden local, evaluated once.
        const { pattern, expr } = this.destructure(depth);
        this.endOfStatement();
        defs.push(...patternDefinitions(pattern, expr, join(pattern.open, expr.span), (of, f) => this.fieldOf(of, f), `${UNREAD}pattern${defs.length}`));
        continue;
      }
      if (t.t === 'name' && this.isOp(this.tokens[this.past(this.p + 1)]!, '=')) {
        this.next(); this.continueLine(); this.next();
        checkName(t.value, t.span);
        const expr = this.expr(0, depth + 1);
        this.endOfStatement();
        defs.push({ name: t.value, nameSpan: t.span, expr, span: join(t.span, expr.span) });
        continue;
      }
      result = this.expr(0, depth + 1);
      this.endOfStatement();
    }
  }
  /** `{ field: expr, … }` (#298). `{` has been read and the next tokens are `name :`. */
  private record(open: Token, depth: number): Expr {
    const fields: RecordField[] = [];
    const seen = new Map<string, Span>();
    // Newlines directly inside a record are spaces: no statement can end there (#361).
    const skipLines = (): void => { while (this.peek().t === 'nl') this.next(); };
    for (;;) {
      skipLines();
      const name = this.next();
      if (this.isOp(name, '}') && fields.length) return this.node({ kind: 'record', fields, span: join(open.span, name.span) }, ...fields.map(f => f.expr));
      if (name.t === 'eof') throw new ParseError(`missing "}" for the record${this.opened(open.span)}`, name.span);
      if (name.t !== 'name') throw new ParseError('expected a field name in the record', name.span);
      if (RESERVED.has(name.value)) throw new ParseError(`"${name.value}" is a reserved word`, name.span);
      const prior = seen.get(name.value);
      if (prior) throw new ParseError(`the field "${name.value}" is already in this record${this.firstLine === undefined ? '' : ` (line ${this.firstLine + prior.line - 1})`}`, name.span);
      if (fields.length === MAX_FIELDS) throw new ParseError(`a record can have at most ${MAX_FIELDS} fields`, name.span);
      seen.set(name.value, name.span);
      skipLines();
      this.expectOp(':');
      const expr = this.expr(0, depth + 1);
      fields.push({ name: name.value, nameSpan: name.span, expr });
      skipLines();
      const sep = this.next();
      if (this.isOp(sep, ',')) continue;
      if (this.isOp(sep, '}')) return this.node({ kind: 'record', fields, span: join(open.span, sep.span) }, ...fields.map(f => f.expr));
      if (sep.t === 'eof') throw new ParseError(`missing "}" for the record${this.opened(open.span)}`, sep.span);
      throw new ParseError(sep.t === 'sep' ? 'record fields are separated by ","' : 'expected "," or "}" after a record field', sep.span);
    }
  }
  /** Inside a block a statement ends at a newline, `;` or the closing brace. */
  private endOfStatement(): void {
    const t = this.peek();
    if (t.t === 'nl' || t.t === 'sep' || this.isOp(t, '}') || t.t === 'eof') return;
    throw unexpectedToken(t, `in the block`);
  }
}

function join(a: Span, b: Span): Span { return { ...a, end: b.end }; }

/** A region where a newline was read as a space (#361): an error in it gets a hint to end the line with ";". */
export type Glue = { block: string; start: number; end: number; line: number; prevLine: number };

/**
 * Parse a calc block's statements. A statement continues across a newline for as long as the next
 * token can continue it (#361); a newline or `;` ends it only where nothing can follow. Errors are
 * per statement: after one, parsing resumes at the next newline or `;` outside braces.
 */
function parseStatements(block: string, text: string, limits: Limits, diagnostics: Diagnostic[], firstLine: number, glues: Glue[], declared: Set<string>, modules: Set<string>, shadowed: Set<string>, calculators: Map<string, Calculator>, locale: string | undefined, module: string | undefined): Raw[] {
  const tokens = tokenize(block, text);
  const p = new ExprParser(tokens, limits.maxDepth, firstLine, calculators, locale, module);
  const out: Raw[] = [];
  for (;;) {
    while (p.peek().t === 'nl' || p.peek().t === 'sep') p.next();
    if (p.peek().t === 'eof') break;
    const begin = p.pos;
    const glued = p.glued.length;
    let end: number;
    try {
      const first = p.peek();
      const isModule = first.t === 'name' && first.value === 'module' && tokens[begin + 1]?.t === 'name';
      const parsed = isModule ? parseModule(p, tokens, firstLine, declared, modules, shadowed, calculators) : parseStatement(p, declared);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const d of items) {
        if (!isModule && modules.has(d.name)) throw new ParseError(`"${d.name}" is already a module`, d.nameSpan);
      }
      for (const d of items) {
        declared.add(d.name);
        if (d.kind === 'function' && arrayFunction(d.name)) shadowed.add(d.name);
        out.push(d);
      }
      end = p.pos;
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      // Resume from the token the error names, not from where the parser stopped: a failed parse may
      // already have read the `;` or newline that ends this statement (#362 review).
      let at = begin;
      while (at < p.pos && tokens[at]!.span.start < e.span.start) at++;
      // A split operator reports at `not` but recovery must include the later `in` line.
      // By position, as a module's parser has tokens of its own.
      const resumeAt = e.resumeAt?.span.start ?? -1;
      while (tokens[at]!.t !== 'eof' && tokens[at]!.span.start < resumeAt) at++;
      end = resume(tokens, begin, at);
      const stmt = tokens.slice(begin, end).filter(t => t.t !== 'nl');
      stmt.push({ t: 'eof', span: tokens[end]!.span });
      const error: Diagnostic = { severity: 'error', message: e.message, span: e.span };
      const named = definedName(stmt);
      const pattern = named ? [] : patternNames(stmt);
      // A name with an error is still a name defined above.
      for (const n of named ? [named] : pattern) declared.add(n.value);
      const fn = stmt[0]!.t === 'name' && stmt[0]!.value === 'fn';
      if (named && fn && arrayFunction(named.value)) shadowed.add(named.value);
      if (named) out.push({ kind: 'broken', name: named.value, nameSpan: named.span, error, ...(fn ? { function: true as const } : {}) });
      // A malformed destructuring still defines its names, as errors (#357), so their uses don't add
      // "unknown name". The shared error is reported once.
      else if (pattern.length) for (const n of pattern) out.push({ kind: 'broken', name: n.value, nameSpan: n.span, error });
      else diagnostics.push(error);
      p.pos = end;
    }
    for (const g of p.glued.slice(glued)) {
      if (g.next >= end) continue;
      const next = tokens[g.next]!;
      let last = g.next;
      while (last + 1 < end && tokens[last + 1]!.t !== 'nl' && tokens[last + 1]!.t !== 'eof') last++;
      glues.push({ block, start: g.before.start, end: tokens[last]!.span.end, line: firstLine + next.span.line - 1, prevLine: firstLine + g.before.line - 1 });
    }
  }
  return out;
}

/**
 * An error where a newline was read as a space (#361) says so: the statement may have swallowed
 * what was meant as the next one, and `;` ends a statement explicitly.
 */
function withGlueHint(d: Diagnostic, glues: readonly Glue[]): Diagnostic {
  if (d.severity !== 'error' || !d.span) return d;
  const span = d.span;
  const g = [...glues].reverse().find(g => g.block === span.block && span.start <= g.end && span.end >= g.start);
  return g ? { ...d, message: `${d.message} (line ${g.line} was read as a continuation of line ${g.prevLine}; end line ${g.prevLine} with ";" to start a new statement)` } : d;
}

/** Where to resume after an error in the statement starting at `begin`: the first newline or `;` outside braces, at or after `at`. */
function resume(tokens: Token[], begin: number, at: number): number {
  let k = begin, braces = 0;
  for (; tokens[k]!.t !== 'eof'; k++) {
    const t = tokens[k]!;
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

/** Defaults are data, never computations or references to the caller. A literal
 * or its declared shape must determine every array element type. */
function checkModuleLiteral(e: Expr, shape?: WrittenConstraint): void {
  if (shape) {
    const kind = e.kind === 'str' ? 'string' : e.kind === 'num' || (e.kind === 'neg' && e.arg.kind === 'num') ? 'number' : e.kind;
    if (shape.kind !== kind) throw new ParseError(`module default must match the declared ${shape.kind} shape`, e.span);
  }
  if (e.kind === 'str' || e.kind === 'num' || (e.kind === 'neg' && e.arg.kind === 'num')) return;
  if (e.kind === 'array') {
    if (!e.items.length && !shape) throw new ParseError('an empty module default needs an element type', e.span);
    if (e.items.length > MAX_ARRAY_LENGTH) throw new ParseError(`a module default array can have at most ${MAX_ARRAY_LENGTH} elements`, e.span);
    for (const item of e.items) checkModuleLiteral(item, shape?.kind === 'array' ? shape.element : undefined);
    return;
  }
  if (e.kind === 'record') {
    const fields = shape?.kind === 'record' ? shape.fields : undefined;
    if (fields && e.fields.length !== fields.size) throw new ParseError('module default must have exactly the declared fields', e.span);
    for (const field of e.fields) {
      if (fields && !fields.has(field.name)) throw new ParseError(`unexpected field "${field.name}" in module default`, field.nameSpan);
      checkModuleLiteral(field.expr, fields?.get(field.name));
    }
    return;
  }
  throw new ParseError(e.kind === 'none' ? 'an input always has a value, so a module default can\'t be none' : 'module inputs require literal data', e.span);
}

function calculatorArgs(defaults: Calculator['defaults'], values: ReadonlyMap<string, Expr>, span: Span): Expr[] {
  return Array.from(defaults, ([key, value]) => values.get(key) ??
    (typeof value === 'number' ? { kind: 'num', value, span } : { kind: 'ref', name: typeof value === 'string' ? value : value.key, span }));
}

/** Bind once in document scope. A call reads just the bindings it does not override,
 * so caller locals cannot capture their expressions or force discarded bindings. */
function bindModule(p: ExprParser, name: string, nameSpan: Span, start: Span, calculators: Map<string, Calculator>): Raw[] {
  p.next();
  p.continueLine();
  const base = p.next();
  const source = base.t === 'name' && calculators.get(base.value);
  if (!source) throw new ParseError('expected an earlier calculator module', base.span);
  if (arrayFunction(name) && !allowsModuleName(name)) throw new ParseError('instance name conflicts with an array built-in', nameSpan);
  p.continueLine();
  const op = p.next();
  if (op.t !== 'name' || op.value !== 'with') throw new ParseError('expected "with" and a binding record', op.span);
  const bindings = p.expr();
  if (bindings.kind !== 'record' || !p.atStatementEnd()) throw new ParseError('expected a literal record of input bindings', bindings.span);
  const defaults = new Map(source.defaults);
  const out: Raw[] = [];
  for (const field of bindings.fields) {
    if (!defaults.has(field.name)) throw new ParseError(`unknown input "${field.name}" of module "${source.target}"`, field.nameSpan);
    const key = `${name}::${field.name}`;
    const span = field.expr.span;
    out.push({ kind: 'value', name: key, nameSpan: field.nameSpan, expr: field.expr, span, binding: source.declarations.get(field.name)! });
    defaults.set(field.name, key);
  }
  if ([...defaults.values()].every(v => typeof v === 'string')) {
    const span = join(start, bindings.span);
    const expr: Expr = { kind: 'call', fn: source.target, args: calculatorArgs(defaults, new Map(), nameSpan), span };
    out.push({ kind: 'value', name, nameSpan, expr, span });
  }
  calculators.set(name, { ...source, defaults });
  return out;
}

/** Local libraries (#611) lower to ordinary definitions, a record of public data and
 * qualified functions. Private keys cannot be spelled by a Calc expression. */
function parseModule(outer: ExprParser, tokens: Token[], line: number, declared: Set<string>, modules: Set<string>, shadowed: Set<string>, calculators: Map<string, Calculator>): Raw[] {
  const start = outer.next().span;
  const id = outer.next();
  if (id.t !== 'name') throw new ParseError('expected a module name', id.span);
  const name = id.value;
  checkName(name, id.span);
  if (declared.has(name)) throw new ParseError(`"${name}" is already defined`, id.span);
  outer.continueLine();
  if (outer.isOp(outer.peek(), '=')) {
    const out = bindModule(outer, name, id.span, start, calculators);
    modules.add(name);
    declared.add(name);
    return out;
  }
  outer.expectOp('{');
  const begin = outer.pos;
  let depth = 1;
  while (outer.peek().t !== 'eof') {
    const t = outer.next();
    if (outer.isOp(t, '{')) depth++;
    if (outer.isOp(t, '}') && --depth === 0) break;
  }
  if (depth) throw new ParseError('missing "}" after module', id.span);
  if (!outer.atStatementEnd()) throw new ParseError('expected a new statement after module', outer.peek().span);
  const close = outer.prev().span;
  const body = tokens.slice(begin, outer.pos - 1);
  body.push({ t: 'eof', span: close });
  const linked = new Map<string, Calculator>();
  const p = new ExprParser(body, outer.maxDepth, line, linked, outer.locale, outer.module);
  const imports = new Set<string>();
  const exports = new Map<string, Span>();
  type Member = Extract<Raw, { kind: 'function' | 'value' | 'input' }>;
  const defaults = new Map<string, CalculatorLiteral>();
  const literals: Raw[] = [];
  const members = new Map<string, Member>();
  for (;;) {
    while (p.peek().t === 'nl' || p.peek().t === 'sep') p.next();
    const t = p.peek();
    if (t.t === 'eof') break;
    const next = body[p.pos + 1]!;
    if (exports.size) throw new ParseError('export must end the module', t.span);
    if (t.t === 'name' && t.value === 'import' && next.t === 'name') {
      if (members.size || imports.has(next.value) || !modules.has(next.value))
        throw new ParseError('import an earlier local module once, before definitions', next.span);
      imports.add(next.value);
      const imported = calculators.get(next.value);
      if (imported && imported.target !== next.value) throw new ParseError('bound instances belong to the document scope', next.span);
      if (imported) linked.set(next.value, imported);
      p.pos += 2;
    } else if (t.t === 'name' && t.value === 'export' && p.isOp(next, '{')) {
      p.pos += 2;
      for (;;) {
        p.continueLine();
        const key = p.next();
        if (key.t !== 'name' || !members.has(key.value)) throw new ParseError('expected a defined module member to export', key.span);
        if (exports.has(key.value)) throw new ParseError(`duplicate export "${key.value}"`, key.span);
        exports.set(key.value, key.span);
        p.continueLine();
        if (!p.isOp(p.peek(), ',')) break;
        p.next();
      }
      p.expectOp('}');
    } else {
      if (t.t === 'name' && t.value === 'module' && next.t === 'name') throw new ParseError('nested modules are not supported', t.span);
      const d = parseStatement(p, imports, true);
      if (Array.isArray(d) || (d.kind !== 'value' && d.kind !== 'function' && d.kind !== 'input'))
        throw new ParseError('expected a module input, value or function', t.span);
      if (d.kind === 'input') {
        const v = d.default;
        const value = v.kind === 'num' ? v.value : v.kind === 'neg' && v.arg.kind === 'num' ? -v.arg.value : undefined;
        if (d.range || d.domain)
          throw new ParseError('module inputs do not yet support ranges or domains', d.default.span);
        if (defaults.size >= MAX_FIELDS) throw new ParseError(`at most ${MAX_FIELDS} module inputs`, d.nameSpan);
        checkModuleLiteral(v, d.constraint);
        if (value !== undefined) defaults.set(d.name, value);
        else {
          // Resolve this value once in document scope. Repeated calls share it
          // even for large nested arrays. The key cannot be authored in Calc.
          const key = `${name}::default::${d.name}`;
          literals.push({ kind: 'value', name: key, nameSpan: d.nameSpan, expr: v, span: d.span });
          defaults.set(d.name, d.constraint ? { key, declared: constraintType(d.constraint) } : { key });
        }
      }
      if (members.has(d.name) || imports.has(d.name)) throw new ParseError(`duplicate module member "${d.name}"`, d.nameSpan);
      members.set(d.name, d);
    }
    if (!p.atStatementEnd()) throw new ParseError('expected a new statement in module', p.peek().span);
  }
  if (!exports.size) throw new ParseError('module needs export { … }', close);

  const keys = new Map<string, string>();
  const prefix = `@${modules.size}:`;
  const scope: NameRewrite = {
    ref(e) {
      const key = keys.get(e.name);
      if (key) return { ...e, name: key };
      // An imported calculator call can include references to its own defaults.
      if (imports.has(e.name) || e.name.includes('::default::')) return e;
      const value = constant(e.name);
      if (value !== undefined) return { kind: 'num', value, span: e.span };
      throw new ParseError(`unknown name "${e.name}" in module "${name}"`, e.span);
    },
    call(e, bound) {
      const root = e.qualifier ?? e.fn;
      if (!bound.has(root)) {
        const key = keys.get(e.fn);
        if (key) return key;
        if (builtin(e.fn) || (arrayFunction(e.fn) && !shadowed.has(e.fn))) return e.fn;
        if ((e.qualifier || calculators.has(root)) && imports.has(root)) return e.fn;
      }
      throw new ParseError(`unknown function "${e.fn}" in module "${name}"`, e.span);
    },
  };
  const out: Raw[] = [...literals];
  const locals: LocalDefinition[] = [];
  const lift = defaults.size > 0 && [...members.values()].some(d => d.kind === 'function');
  const helpers = new Map<string, CalculatorHelper>();
  const params: string[] = [];
  const paramSpans: Span[] = [];
  if (lift) {
    // Preserve the value graph as block locals. A helper sees only the earlier
    // locals it reads, with transitive inputs passed as hidden typed arguments.
    const lifted = new Map<string, CalculatorHelper>();
    const dependencies = new Map<string, Set<string>>();
    const key = (member: string) => `$${member}`;
    let expanded = 0;
    for (const d of members.values()) {
      if (d.kind === 'input') {
        params.push(key(d.name));
        paramSpans.push(d.nameSpan);
        keys.set(d.name, key(d.name));
        continue;
      }
      const used = new Set<string>();
      const capture = (member: string, span: Span): Expr => {
        used.add(member);
        return { kind: 'ref', name: key(member), span };
      };
      const lexical: NameRewrite = {
        ref(e) {
          if (keys.has(e.name)) return capture(e.name, e.span);
          if (lifted.has(e.name)) throw new ParseError(functionAsValue(e.name), e.span);
          return scope.ref(e);
        },
        call(e, bound) {
          const helper = lifted.get(e.fn);
          if (!helper) {
            if (keys.has(e.fn)) throw new ParseError(`"${e.fn}" is not a function`, e.span);
            return scope.call!(e, bound);
          }
          if (bound.has(e.fn)) throw new ParseError(`"${e.fn}" is not a function here`, e.span);
          if (e.args.length !== helper.arity) throw new ParseError(`wrong argument count for "${e.fn}"`, e.span);
          const args = [...helper.inputs.map(n => capture(n, e.span)), ...e.args];
          return { ...e, fn: helper.fn, args, authored: { name: e.fn, hidden: helper.inputs.length } };
        },
      };
      if (d.kind === 'value') {
        const expr = rewriteNames(d.expr, lexical);
        locals.push({ name: key(d.name), nameSpan: d.nameSpan, span: d.span, expr });
        dependencies.set(d.name, used);
        keys.set(d.name, key(d.name));
        continue;
      }
      const problems: Diagnostic[] = [];
      functionScope(d, problems);
      if (problems.length) throw new ParseError(problems[0]!.message, problems[0]!.span!);
      let expr = rewriteNames(d.body, lexical, new Set(d.params));
      // Set iteration also visits newly added dependencies. No recursive expansion.
      for (const member of used) for (const dep of dependencies.get(member) ?? []) used.add(dep);
      const inputs = [...used].filter(n => defaults.has(n));
      const defs = locals.filter(v => used.has(v.name.slice(1)));
      for (const v of defs) {
        expanded += v.span.end - v.span.start + 1;
        if (expanded > DEFAULT_LIMITS.maxSourceLength) throw new ParseError('module helper dependencies are too large', d.nameSpan);
      }
      // Captured definitions were authored outside parameter scope. Keep a
      // same-named helper parameter from shadowing their imports or built-ins.
      const renamed = new Map<string, string>();
      if (defs.length) for (const arg of d.params) {
        if (imports.has(arg) || arrayFunction(arg)) renamed.set(arg, `@${arg}`);
      }
      if (renamed.size) expr = rewriteNames(expr, { ref: e => ({ ...e, name: renamed.get(e.name) ?? e.name }) });
      const fn = `${name}::${d.name}`;
      const helper = { fn, inputs, arity: d.params.length };
      lifted.set(d.name, helper);
      if (exports.has(d.name)) helpers.set(d.name, helper);
      out.push({ kind: 'function', name: fn, nameSpan: d.nameSpan, span: d.span,
        params: [...inputs.map(key), ...d.params.map(p => renamed.get(p) ?? p)], declaredParams: inputs.map(input => defaults.get(input)!),
        paramSpans: [...inputs.map(input => members.get(input)!.nameSpan), ...d.paramSpans],
        body: defs.length ? { kind: 'block', defs, result: expr, span: expr.span } : expr });
    }
  } else for (const d of members.values()) {
    const key = defaults.size ? d.name : d.kind === 'function' && exports.has(d.name) ? `${name}.${d.name}` : prefix + d.name;
    if (d.kind === 'input') {
      params.push(key);
      paramSpans.push(d.nameSpan);
    } else if (d.kind === 'function') {
      out.push({ ...d, name: key, body: rewriteNames(d.body, scope, new Set(d.params)) });
    } else {
      const value = { ...d, name: key, expr: rewriteNames(d.expr, scope) };
      if (defaults.size) locals.push(value);
      else out.push(value);
    }
    keys.set(d.name, key);
  }
  const fields: RecordField[] = [];
  for (const [member, span] of exports) {
    if (members.get(member)!.kind !== 'function')
      fields.push({ name: member, nameSpan: span, expr: { kind: 'ref', name: keys.get(member)!, span } });
  }
  const span = join(start, close);
  if (defaults.size) {
    if (arrayFunction(name) && !allowsModuleName(name)) throw new ParseError('calculator name conflicts with an array built-in', id.span);
    if (!fields.length) throw new ParseError('a calculator must export at least one data value', close);
    if (fields.length > MAX_FIELDS) throw new ParseError(`at most ${MAX_FIELDS} module outputs`, close);
    const result: Expr = { kind: 'record', fields, span };
    const body: Expr = { kind: 'block', defs: locals, result, span };
    out.push({ kind: 'function', name, nameSpan: id.span, params, paramSpans, body, span, declaredParams: [...defaults.values()], memberCount: defaults.size - literals.length + locals.length });
    calculators.set(name, { target: name, declarations: defaults, defaults, helpers });
  } else if (fields.length) out.push({ kind: 'value', name, nameSpan: id.span, span, expr: { kind: 'record', fields, span } });
  modules.add(name);
  declared.add(name);
  return out;
}

/**
 * A range bound is a number. A comparison, membership or logical operator there makes it 0 or 1,
 * which is never what was meant: `input x = 0 in 0..10` followed by a line `  == 10` used to
 * continue the maximum and silently give the range 0..1 (#425).
 */
function checkBound(p: ExprParser, bound: Expr, which: 'minimum' | 'maximum'): void {
  const op = bound.kind === 'not' ? (bound.arg.kind === 'bin' && bound.arg.op === 'in' ? 'not in' : 'not')
    : bound.kind === 'bin' && (comparisons.has(bound.op) || bound.op === 'and' || bound.op === 'or') ? bound.op : undefined;
  if (op) throw new ParseError(`the range's ${which} can't use "${op}": it would be 0 or 1; write the bound as a number, such as 0..10`, bound.span, p.peek());
}

function parseStatement(p: ExprParser, declared: ReadonlySet<string>, inModule = false): Raw | Raw[] {
  if (p.atPattern()) return parseDestructuring(p);
  if (p.atArrayPattern()) p.rejectArrayPattern();
  const first = p.next();
  const start = first.span;
  if (first.t === 'name' && first.value === 'input') {
    const name = p.next();
    if (name.t !== 'name') throw new ParseError('expected the input\'s name', name.span);
    checkName(name.value, name.span);
    p.continueLine();
    p.expectOp('=');
    const def = p.beforeIn();
    let range: { min: Expr; max: Expr } | undefined;
    let constraint: WrittenConstraint | undefined;
    let domain: Expr | undefined;
    p.continueIf(t => t.t === 'name' && t.value === 'in');
    const t = p.peek();
    if (t.t === 'name' && t.value === 'in') {
      p.next();
      p.continueLine();
      const token = p.peek();
      // Preserve domains and range expressions referencing a prior binding named string.
      const scalarShape = token.t === 'name' && (token.value === 'string' || (inModule && token.value === 'number')) && !declared.has(token.value);
      if (scalarShape || startsConstraint(p, def.kind === 'record')) constraint = parseConstraint(p, ParseError, declared, inModule);
      else {
        const min = p.expr();
        p.continueIf(t => t.t === 'op' && t.value === '..');
        // `in a..b` is a range; `in [10, 15, 20]` or `in name` without `..` is a finite domain (#566).
        if (p.isOp(p.peek(), '..')) {
          p.next();
          const max = p.expr();
          checkBound(p, min, 'minimum');
          checkBound(p, max, 'maximum');
          range = { min, max };
        } else domain = min;
      }
    }
    if (!p.atStatementEnd()) {
      const word = (p.peek() as { value?: string }).value ?? '';
      throw new ParseError(`unexpected "${word}" after the input definition${domain && word === 'to' ? '; write a range with two dots, such as in 0..5' : ''}`, p.peek().span);
    }
    const end = p.prev().span;
    return { kind: 'input', name: name.value, nameSpan: name.span, default: def, span: join(start, end),
      ...(range ? { range } : {}), ...(domain ? { domain } : {}), ...(constraint ? { constraint } : {}) };
  }
  // `assert expr` (#553): a keyword only at the start of a statement and not before `=`, so `assert` stays a name.
  if (first.t === 'name' && first.value === 'assert' && !p.isOp(p.peek(), '=')) {
    if (p.atStatementEnd()) throw new ParseError('assert needs a condition, such as assert len(xs) == 3', first.span);
    const expr = p.expr();
    // A comma inside a call, an array or a record belongs to the expression, so one here starts the message.
    const message = p.isOp(p.peek(), ',') ? assertMessage(p) : undefined;
    if (!p.atStatementEnd()) {
      const t = p.peek();
      throw unexpectedToken(t, message === undefined ? 'after the assertion' : "after the assertion's message");
    }
    // The statement ends at its last token, a closing parenthesis or the message included.
    return { kind: 'assert', name: `\0assert:${first.span.block}:${first.span.start}`, nameSpan: first.span, expr, ...(message === undefined ? {} : { message }), span: join(start, p.prev().span) };
  }
  if (first.t === 'name' && first.value === 'fn' && !(p.peek().t === 'op' && (p.peek() as { value: string }).value === '=')) return parseFunction(p, start);
  if (first.t !== 'name') throw new ParseError('a line must start with a name, "input" or "fn"', first.span);
  checkName(first.value, first.span);
  p.continueLine();
  const eq = p.peek();
  if (eq.t === 'op' && eq.value === '(') throw new ParseError(`to define a function, write "fn ${first.value}(…) { … }"`, eq.span);
  p.expectOp('=');
  const expr = p.expr();
  if (!p.atStatementEnd()) {
    const t = p.peek();
    throw unexpectedToken(t, `after the expression`);
  }
  return { kind: 'value', name: first.value, nameSpan: first.span, expr, span: join(start, expr.span) };
}

/**
 * The message of `assert expr, "message"` (#595), at its comma: one nonempty string literal of at most
 * MAX_ASSERT_MESSAGE characters, on this line or the next. It is plain text, never evaluated.
 */
function assertMessage(p: ExprParser): string {
  const comma = p.next();
  // Go to the next line only for a string, so a forgotten message doesn't take in the statement below.
  const at = p.pos;
  while (p.peek().t === 'nl') p.next();
  if (p.peek().t !== 'str' && p.peek().t !== 'bad') p.pos = at;
  if (p.atStatementEnd()) throw new ParseError('expected the assertion\'s message after ",", in double quotes', comma.span);
  const t = p.next();
  if (t.t === 'bad') throw new ParseError(t.message, t.span);
  if (t.t !== 'str') throw new ParseError('an assertion\'s message must be a string literal, such as assert len(xs) == 3, "one x per month"', t.span);
  if (!t.value.trim()) throw new ParseError("an assertion's message can't be empty", t.span);
  const length = [...t.value].length;
  if (length > MAX_ASSERT_MESSAGE) throw new ParseError(`an assertion's message can have at most ${MAX_ASSERT_MESSAGE} characters; this one has ${length}`, t.span);
  return t.value;
}

/**
 * `{ x, y: name } = expr` (#357): one definition per name, reading that field of `expr`. Each reads
 * its field through the same expression: records are lazy, so a name evaluates only what its field
 * needs, and a name or field chain on the right costs nothing more.
 */
function parseDestructuring(p: ExprParser): Raw[] {
  const { pattern, expr } = p.destructure(0);
  if (!p.atStatementEnd()) {
    const t = p.peek();
    throw unexpectedToken(t, `after the expression`);
  }
  const defs = patternDefinitions(pattern, expr, join(pattern.open, expr.span), (of, f) => p.fieldOf(of, f));
  // A placeholder field (#818) is a check, not a name: at the top level there is no shared block, so a
  // name carries the checks written before it, and the last name those after it, as unused hidden
  // locals, type-checked but never evaluated. Missing fields are then reported in source order (#844).
  const last = defs.filter(d => !isPlaceholder(d.name)).at(-1);
  const out: Raw[] = [];
  let checks: typeof defs = [];
  defs.forEach((d, i) => {
    if (isPlaceholder(d.name)) { checks.push(d); return; }
    if (d === last) checks = [...checks, ...defs.slice(i + 1)];
    out.push({ kind: 'value', ...d, ...(checks.length ? { expr: p.withChecks(checks, d.expr), checked: true as const } : {}) });
    checks = [];
  });
  return out;
}

/** `fn name(params) body` (#275); `fn` has been read. The body is one expression (#356), on this line or the next (#361). */
function parseFunction(p: ExprParser, start: Span): Raw {
  const name = p.next();
  if (name.t !== 'name') throw new ParseError('expected the function\'s name after "fn"', name.span);
  checkName(name.value, name.span);
  p.continueLine();
  const open = p.peek();
  if (!(open.t === 'op' && open.value === '(')) throw new ParseError(`expected "(" after "fn ${name.value}"`, open.span);
  p.next();
  const params: string[] = [];
  const paramSpans: Span[] = [];
  // A record pattern in place of a parameter (#809) is a hidden parameter that its names read.
  const patterns: { param: string; pattern: RecordPattern; span: Span }[] = [];
  // Every name the parameters define, plain or in a pattern, in written order: each is defined once.
  const taken = new Set<string>();
  const take = (value: string, span: Span): void => {
    if (taken.has(value)) throw new ParseError(`"${value}" is already a parameter of ${name.value}`, span);
    taken.add(value);
  };
  const isOp = (t: Token, v: string): boolean => t.t === 'op' && t.value === v;
  if (!isOp(p.peek(), ')')) {
    for (;;) {
      if (isOp(p.peek(), '{')) {
        const pattern = p.recordPattern();
        for (const d of patternDefinitions(pattern, { kind: 'num', value: 0, span: pattern.open }, pattern.open, of => of)) take(d.name, d.nameSpan);
        const span = join(pattern.open, pattern.close);
        const param = `${UNREAD}param${params.length}`;
        patterns.push({ param, pattern, span });
        params.push(param);
        paramSpans.push(span);
      } else {
        p.rejectArrayPattern();
        const t = p.next();
        if (t.t !== 'name') throw new ParseError(`expected a parameter name or a pattern { … } in "fn ${name.value}(…)"`, t.span);
        // `_` (#818): an argument the body doesn't read; it may repeat.
        const param = t.value === PLACEHOLDER ? placeholder(t.span) : t.value;
        if (param === t.value) { checkName(t.value, t.span); take(t.value, t.span); }
        params.push(param);
        paramSpans.push(t.span);
      }
      if (isOp(p.peek(), ',')) { p.next(); continue; }
      break;
    }
  }
  const close = p.expectOp(')');
  // The body is any expression, as on the right side of `=` (#356), on this line or the next (#361).
  p.continueLine();
  const first = p.peek();
  if (p.atStatementEnd()) throw new ParseError(`fn ${name.value}(…) needs a body: an expression or a block { … }`, close.span);
  if (isOp(first, '=')) throw new ParseError(`write the body of ${name.value} without "=": fn ${name.value}(…) expression`, first.span);
  const expr = p.expr();
  if (!p.atStatementEnd()) {
    const t = p.peek();
    throw unexpectedToken(t, `after the body of ${name.value}`);
  }
  const body = expr.kind === 'block' ? expr : p.asBlock(expr) as Extract<Expr, { kind: 'block' }>;
  if (!patterns.length) return { kind: 'function', name: name.value, nameSpan: name.span, params, paramSpans, body, span: join(start, p.prev().span) };
  // Each pattern's names are the body's first locals, reading the hidden parameter (#809). A body
  // local can't reuse one, as it can't reuse a plain parameter.
  for (const d of body.defs) if (taken.has(d.name)) throw new ParseError(`"${d.name}" is already a parameter of ${name.value}`, d.nameSpan);
  const defs = patterns.flatMap(({ param, pattern, span }) => patternDefinitions(pattern, { kind: 'ref', name: param, span }, span, (of, f) => p.fieldOf(of, f)));
  return { kind: 'function', name: name.value, nameSpan: name.span, params, paramSpans, body: { ...body, defs: [...defs, ...body.defs] }, span: join(start, p.prev().span), patternNames: defs.map(d => d.nameSpan) };
}

function checkName(name: string, span: Span): void {
  if (name === PLACEHOLDER) throw new ParseError('"_" is a placeholder; give the value a name', span);
  if (RESERVED.has(name)) throw new ParseError(`"${name}" is a reserved word`, span);
  if (builtin(name)) throw new ParseError(`"${name}" is a built-in function and can't be redefined`, span);
}

/** One block's names while its references are checked: all its locals, and those defined so far. */
type Scope = { names: Map<string, Span>; visible: Set<string>; used: Set<string>; current?: string; parent?: Scope };
/** A call to a name that isn't a built-in: checked against document functions by the caller (#275). */
type Call = { name: string; span: Span; args: number };
type RefContext = {
  /** Calls to user functions go here; without it they are unknown functions. */
  calls?: Call[];
  /** Unused-local warnings go here; without it they are dropped. */
  warnings?: Diagnostic[];
  /** Every block-local name seen, for the "local to a block" hint on unknown names. */
  locals?: Map<string, Span>;
  /** Where each block starts in the document, for the lines that messages name (#772). */
  lines?: BlockLines;
  scope?: Scope;
  /** Source-local evidence shared by copies of a flattened record block (#325). */
  onLocalUse?: (span: Span) => void;
  onUnusedLocal?: (warning: Diagnostic) => void;
};

/**
 * Free names an expression refers to (block locals are resolved and left out); also checks calls
 * against the built-ins and block scope rules (#217).
 */
export function collectRefs(expr: Expr, refs: Map<string, Span>, problems: Diagnostic[], context: RefContext = {}): void {
  const visit = (e: Expr): void => collectRefs(e, refs, problems, context);
  switch (expr.kind) {
    case 'str': case 'num': case 'none':
    case 'skip': return;
    case 'coalesce': visit(expr.left); visit(expr.right); return;
    case 'ref': {
      for (let s = context.scope; s; s = s.parent) {
        if (s.visible.has(expr.name)) { s.used.add(expr.name); context.onLocalUse?.(s.names.get(expr.name)!); return; }
        const at = s.names.get(expr.name);
        // A block that defines a name never reads an outer one with that name (rules 5 and 6).
        if (at) {
          problems.push({ severity: 'error', span: expr.span, message: s.current === expr.name ? `"${expr.name}" can't refer to itself`
            : `"${expr.name}" is used before its definition in this block${lineNote(at, expr.span, context.lines)}` });
          return;
        }
      }
      if (!refs.has(expr.name)) refs.set(expr.name, expr.span);
      return;
    }
    case 'not':
    case 'neg': visit(expr.arg); return;
    case 'if': for (const arg of expr.args) visit(arg); return;
    case 'bin': visit(expr.left); visit(expr.right); return;
    case 'call': {
      const b = builtin(expr.fn);
      const array = arrayFunction(expr.fn);
      if (!b) {
        let local = false;
        for (let s = context.scope; s && !expr.qualifier && !local; s = s.parent) local = s.names.has(expr.fn);
        if (local) problems.push({ severity: 'error', message: `"${expr.fn}" is a number here, not a function`, span: expr.span });
        // An array function (#376) is checked with the user's functions: a function of the same name, defined above, wins.
        else if (context.calls) context.calls.push({ name: expr.fn, span: expr.span, args: expr.args.length });
        else if (array) {
          if (!takes(array, expr.args.length)) problems.push({ severity: 'error', message: wrongCount(expr.fn, array, expr.args.length), span: expr.span });
        }
        else problems.push({ severity: 'error', message: `unknown function "${expr.fn}"`, span: expr.span });
      } else if (expr.args.length < b.min || expr.args.length > b.max) {
        const want = b.min === b.max ? `${b.min}` : b.max === Infinity ? `at least ${b.min}` : `${b.min} or ${b.max}`;
        problems.push({ severity: 'error', message: `${expr.fn} takes ${want} argument${b.max === 1 ? '' : 's'}, got ${expr.args.length}`, span: expr.span });
      }
      for (const a of expr.args) visit(a);
      return;
    }
    case 'record': for (const f of expr.fields) visit(f.expr); return;
    case 'with': visit(expr.base); visit(expr.rec); return;
    case 'field': visit(expr.of); return;
    case 'index': visit(expr.of); visit(expr.index); return;
    case 'array': for (const item of expr.items) visit(item); return;
    // A document array is read by name; its own names were checked at its definition (#376).
    case 'arrayRef': if (!refs.has(expr.name)) refs.set(expr.name, expr.span); return;
    case 'for': {
      // The 0.23.0 filter `if c do e` still works; the body form `if c then e` is the one to use (#396).
      if (expr.doFilter) context.warnings?.push({ severity: 'warning', span: expr.doFilter, message: `write "then" here: for ${expr.name.startsWith(UNREAD) ? '{ … }' : expr.name} in … if condition then value; "if … do" is the older form` });
      // The source is read outside the loop; the name is visible in the filter and the body (#376).
      visit(expr.source);
      const scope: Scope = { names: new Map([[expr.name, expr.nameSpan]]), visible: new Set([expr.name]), used: new Set(), ...(context.scope ? { parent: context.scope } : {}) };
      if (context.locals && !context.locals.has(expr.name) && !expr.name.startsWith(UNREAD)) { context.locals.set(expr.name, expr.nameSpan); loopNames.set(expr.nameSpan, 'for'); }
      const inner: RefContext = { ...context, scope };
      if (expr.filter) collectRefs(expr.filter, refs, problems, inner);
      collectRefs(expr.body, refs, problems, inner);
      return;
    }
    case 'loop': {
      // The initial value and the source are read outside the loop; the state and the element only in the body (#451).
      visit(expr.init);
      visit(expr.over);
      const scope: Scope = { names: new Map([[expr.state, expr.stateSpan], [expr.name, expr.nameSpan]]), visible: new Set([expr.state, expr.name]), used: new Set(), ...(context.scope ? { parent: context.scope } : {}) };
      for (const [n, span] of [[expr.state, expr.stateSpan], [expr.name, expr.nameSpan]] as const)
        if (context.locals && !context.locals.has(n) && !n.startsWith(UNREAD)) { context.locals.set(n, span); loopNames.set(span, expr.mode); }
      collectRefs(expr.body, refs, problems, { ...context, scope });
      return;
    }
    case 'block': {
      const scope: Scope = { names: new Map(), visible: new Set(), used: new Set(), ...(context.scope ? { parent: context.scope } : {}) };
      // The statements with a redefinition error (#844): their other names are not warned about, as the error comes first.
      const redefined = new Set<string>();
      for (const d of expr.defs) {
        const prior = scope.names.get(d.name);
        if (prior) redefined.add(`${d.span.start}:${d.span.end}`);
        if (prior) problems.push({ severity: 'error', span: d.nameSpan, message: `"${d.name}" is already defined in this block${lineNote(prior, d.nameSpan, context.lines)}` });
        else scope.names.set(d.name, d.nameSpan);
        if (context.locals && !context.locals.has(d.name) && !d.name.startsWith(UNREAD) && !d.scopeOnly) {
          context.locals.set(d.name, d.nameSpan);
          if (d.binder) loopNames.set(d.nameSpan, d.binder);
        }
      }
      const inner: RefContext = { ...context, scope };
      for (const d of expr.defs) {
        scope.current = d.name;
        collectRefs(d.expr, refs, problems, inner);
        scope.visible.add(d.name);
      }
      delete scope.current;
      collectRefs(expr.result, refs, problems, inner);
      // A record local (#298) is one local per field, named "local.field": warn once, if no field is read.
      const warned = new Set<string>();
      for (const d of expr.defs) {
        // A literal's unread fields (#298) are kept only to be checked.
        if (d.name.startsWith(UNREAD) || d.scopeOnly || redefined.has(`${d.span.start}:${d.span.end}`)) continue;
        const dot = d.name.indexOf('.');
        const local = dot < 0 ? d.name : d.name.slice(0, dot);
        if (warned.has(local)) continue;
        const used = dot < 0 ? scope.used.has(d.name) : expr.defs.some(x => x.name.startsWith(`${local}.`) && scope.used.has(x.name));
        if (used) continue;
        warned.add(local);
        const warning: Diagnostic = { severity: 'warning', span: d.nameSpan, message: d.binder ? `the name "${local}" in the pattern is not used by the loop` : `the local "${local}" is not used by the block's result` };
        if (context.onUnusedLocal) context.onUnusedLocal(warning); else context.warnings?.push(warning);
      }
    }
  }
}

/** Preserve member order and repetitions unless the host explicitly binds this input. */
function arrayInputDefault(members: readonly Expr[], values: readonly (number | undefined)[], range: { min: number; max: number } | undefined, problems: Diagnostic[], normalize?: ArrayNormalizer, domain?: readonly number[]): readonly number[] | undefined {
  const out: number[] = [];
  members.forEach((member, i) => {
    const v = values[i];
    if (v === undefined) return;
    const value = v === 0 ? 0 : v;
    if (domain) { if (!domain.includes(value)) problems.push({ severity: 'error', span: member.span, message: `the default member ${value} is not in the domain ${formatDomain(domain)}` }); }
    else if (range && (value < range.min || value > range.max)) problems.push({ severity: 'error', span: member.span, message: `the default member ${value} is outside ${range.min}..${range.max}` });
    out.push(value);
  });
  if (problems.length || out.length !== members.length) return undefined;
  const problem = normalize?.(out);
  if (problem) {
    problems.push({ severity: 'error', span: members[problem.index]!.span, message: problem.message });
    return undefined;
  }
  return Object.freeze(out);
}

/**
 * Why input metadata isn't a constant: name the input it depends on (and the block local it goes
 * through, #217), or the live name, before falling back to the general message.
 */
function notConstant(role: string, deps: ReadonlySet<string>, expr: Expr, names: ReadonlyMap<string, NameInfo>, definitions: readonly Definition[]): string {
  const input = [...deps].find(d => names.get(d)?.kind === 'input');
  if (input) {
    const local = throughLocal(expr, input);
    return `the ${role} depends on input "${input}"${local ? ` through "${local}"` : ''}; input metadata must be a constant`;
  }
  const live = [...deps][0];
  if (live) {
    // Name the input behind the live value too, through the simplified dependencies so a discarded branch is never blamed.
    const cause = inputBehind(live, names, definitions);
    return `the ${role} depends on "${live}"${cause ? `, which depends on input "${cause}"` : ', which is not a proven constant'}; input metadata must be a constant`;
  }
  return 'input metadata needs a finite numeric constant proven within calc limits';
}

/** An input that `name` depends on, directly or through other definitions; iterative and visits each name once. */
function inputBehind(name: string, names: ReadonlyMap<string, NameInfo>, definitions: readonly Definition[]): string | undefined {
  const seen = new Set<string>([name]);
  const queue = [name];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const info = names.get(next);
    if (info?.kind === 'input') return next;
    const def = info && info.index >= 0 ? definitions[info.index] : undefined;
    for (const dep of def?.deps ?? []) if (!seen.has(dep)) { seen.add(dep); queue.push(dep); }
  }
  return undefined;
}

/** The first block local whose own expression reads `name` directly. */
function throughLocal(expr: Expr, name: string): string | undefined {
  const reads = (e: Expr): boolean => {
    const refs = new Map<string, Span>();
    collectRefs(e, refs, []);
    return refs.has(name);
  };
  const find = (e: Expr): string | undefined => {
    if (e.kind === 'block') {
      for (const d of e.defs) if (reads(d.expr)) return find(d.expr) ?? d.name;
      return find(e.result);
    }
    for (const c of e.kind === 'bin' || e.kind === 'coalesce' ? [e.left, e.right] : e.kind === 'neg' || e.kind === 'not' ? [e.arg] : e.kind === 'if' || e.kind === 'call' ? e.args : []) {
      const found = find(c);
      if (found) return found;
    }
    return undefined;
  };
  return find(expr);
}

/** The name spans of `for` loops and of `fold`/`scan` (#451), so the unknown-name hint can say which construct a name belongs to (#376). */
const loopNames = new WeakMap<Span, string>();

/** The unknown-name message, with a hint when the name exists only inside a block or a `for`, or a known name is close (#613). */
function unknownName(ref: string, at: Span, locals: ReadonlyMap<string, Span>, names: ReadonlyMap<string, NameInfo>, lines?: BlockLines): string {
  if (ref === PLACEHOLDER) return '"_" is a placeholder and has no value';
  const local = locals.get(ref);
  if (!local || (local.block !== at.block && lines?.modules?.has(local.block))) return `unknown name "${ref}"${suggestion(ref, names)}`;
  return `unknown name "${ref}"; "${ref}" is local to the ${loopNames.get(local) ?? 'block'}${lines ? ` ${linePlace(local, at, lines)}` : ''}`;
}

/**
 * Check calls to user functions (#275): the callee must be a function defined above (so there is
 * no recursion), and the number of arguments must match. `self` is the function being defined.
 */
function checkCalls(calls: readonly Call[], self: string | undefined, names: ReadonlyMap<string, NameInfo>, firstAt: ReadonlyMap<string, Span>,
  functions: ReadonlyMap<string, UserFunction>, problems: Diagnostic[], lines?: BlockLines): void {
  for (const c of calls) {
    const info = names.get(c.name);
    const array = arrayFunction(c.name);
    // An array function (#376), unless a function of that name is defined above.
    if (array && !(info?.kind === 'function')) {
      if (!takes(array, c.args)) problems.push({ severity: 'error', span: c.span, message: wrongCount(c.name, array, c.args) });
      continue;
    }
    if (!info) {
      const later = firstAt.get(c.name);
      problems.push({ severity: 'error', span: c.span, message: c.name === self ? `"${c.name}" can't call itself; a function can call only functions defined above it`
        : later ? `"${c.name}" is defined later${lineNote(later, c.span, lines)}; a function must be defined above its calls` : `unknown function "${c.name}"${suggestion(c.name, names, true)}` });
      continue;
    }
    if (info.kind !== 'function') { problems.push({ severity: 'error', span: c.span, message: `"${c.name}" is not a function` }); continue; }
    const fn = functions.get(c.name);
    if (fn && fn.params.length !== c.args)
      problems.push({ severity: 'error', span: c.span, message: `${c.name} takes ${fn.params.length} argument${fn.params.length === 1 ? '' : 's'}, got ${c.args}` });
  }
}

/**
 * The parameters' scope for checking a function body (#275). Duplicate parameters, and body
 * locals that reuse a parameter's name, are errors.
 */
function functionScope(r: Extract<Raw, { kind: 'function' }>, problems: Diagnostic[]): Scope {
  const names = new Map<string, Span>();
  r.params.forEach((param, i) => {
    const prior = names.get(param);
    if (prior) problems.push({ severity: 'error', span: r.paramSpans[i]!, message: `"${param}" is already a parameter of ${r.name}` });
    else names.set(param, r.paramSpans[i]!);
  });
  if (r.body.kind === 'block') for (const d of r.body.defs) {
    if (names.has(d.name)) problems.push({ severity: 'error', span: d.nameSpan, message: `"${d.name}" is already a parameter of ${r.name}` });
  }
  return { names, visible: new Set(names.keys()), used: new Set() };
}

/** A function name used without a call (#275). */
function functionAsValue(ref: string): string { return `"${ref}" is a function; call it as ${ref}(…)`; }

/**
 * Document names an expression depends on: its own references, plus every name the functions it
 * calls read (#275). A call to a function with an error depends on that function's name.
 */
function freeNames(refs: Iterable<string>, calls: readonly Call[], functions: ReadonlyMap<string, UserFunction> | undefined): Set<string> {
  const out = new Set(refs);
  for (const c of calls) {
    const fn = functions?.get(c.name);
    if (fn) for (const name of fn.free) out.add(name);
    else out.add(c.name);
  }
  return out;
}

/**
 * An expression that calls user functions must stay within a fixed structural depth (#275), so
 * that preparation, cost and evaluation never exhaust the JS stack. The host's own, possibly
 * tighter, nesting limit is enforced at evaluation: see `sourceDepth`.
 */
function tooDeep(e: Expr, calls: readonly Call[], maxNesting: number, problems: Diagnostic[]): void {
  if (!calls.length) return;
  const depth = nesting(e, new Map());
  if (depth > maxNesting) problems.push({ severity: 'error', span: e.span, message: `the calculation nests too deeply with the functions it calls (${depth} levels, limit ${maxNesting})` });
}

/** The signatures of a program's functions, for an expression compiled against it. */
function signaturesOf(program: Program): Signatures {
  return fn => program.functions?.get(fn)?.signature ?? (program.names.get(fn)?.kind === 'function' ? null : undefined);
}

/** Whether `name`, a name of an array built-in, is a document function with an error. */
const failedFunction = (name: string, functions: ReadonlyMap<string, UserFunction> | undefined, names: ReadonlyMap<string, NameInfo>): boolean =>
  arrayFunction(name) !== undefined && names.get(name)?.kind === 'function' && !functions?.has(name);

/**
 * Link each call to a user function with its definition (#275). Built-in calls are unchanged. A call to a function
 * with an error never runs the array built-in of the same name (#675): it becomes a read of that name, whose
 * result is `depends on an error in text`, as evaluation gives for a call to any other function with an error.
 */
function bindCalls(e: Expr, functions: ReadonlyMap<string, UserFunction> | undefined, names: ReadonlyMap<string, NameInfo>): Expr {
  if (!functions?.size && !Object.keys(ARRAY_FUNCTIONS).some(name => failedFunction(name, functions, names))) return e;
  return link(e, functions, names);
}
function link(e: Expr, functions: ReadonlyMap<string, UserFunction> | undefined, names: ReadonlyMap<string, NameInfo>): Expr {
  const bind = (x: Expr): Expr => link(x, functions, names);
  switch (e.kind) {
    case 'str': case 'num': case 'none':
    case 'ref':
    case 'skip':
    case 'arrayRef': return e; // bound at the array's definition (#376)
    case 'coalesce': return { ...e, left: bind(e.left), right: bind(e.right) };
    case 'neg':
    case 'not': return { ...e, arg: bind(e.arg) };
    case 'if': return { ...e, args: e.args.map(bind) };
    case 'bin': return { ...e, left: bind(e.left), right: bind(e.right) };
    case 'block': return { ...e, defs: e.defs.map(d => ({ ...d, expr: bind(d.expr) })), result: bind(e.result) };
    case 'record': return { ...e, fields: e.fields.map(f => ({ ...f, expr: bind(f.expr) })) };
    case 'with': return { ...e, base: bind(e.base), rec: bind(e.rec) };
    case 'field': return { ...e, of: bind(e.of) };
    case 'index': return { ...e, of: bind(e.of), index: bind(e.index) };
    case 'array': return { ...e, items: e.items.map(bind) };
    case 'for': return { ...e, source: bind(e.source), ...(e.filter ? { filter: bind(e.filter) } : {}), body: bind(e.body) };
    case 'loop': return { ...e, init: bind(e.init), over: bind(e.over), body: bind(e.body) };
    case 'call': {
      if (failedFunction(e.fn, functions, names)) return { kind: 'ref', name: e.fn, span: e.span };
      const target = builtin(e.fn) ? undefined : functions?.get(e.fn);
      return { ...e, args: e.args.map(bind), ...(target ? { target } : {}) };
    }
  }
}

/** The type of a document array name (#376, #507): of numbers, of records of its element shape, or of arrays (CALC-NESTED milestone 4c). */
function arrayTypeOf(program: Program, name: string): Type | undefined {
  if (!program.arrays?.has(name)) return undefined;
  const rows = program.rowShapes?.get(name);
  const of = program.nestedArrays?.get(name);
  return rows ? { rows } : of ? { of } : program.stringArrays?.has(name) ? 'strings' : program.emptyArrays?.has(name) ? 'empty' : 'array';
}

/**
 * Resolve records in every statement (#298), in document order. A record-valued definition
 * becomes a `record` statement followed by one `value` statement per numeric field; everything
 * after this sees only numeric expressions. A statement whose records don't check becomes
 * `broken`, and carries its other problems (`more`), which are reported right after the first.
 */
function resolveDocument(raws: readonly Raw[], diagnostics: Diagnostic[], untyped: Set<string>, lines: BlockLines): Raw[] {
  const types = new Map<string, Type>();
  const doc: DocTypes = name => types.get(name);
  const literalType = (v: CalculatorLiteral): Type => typeof v === 'number' ? 'number' : v.declared ?? doc(v.key) ?? 'unknown';
  // Each array's uses share its cell, which the names pass fills with its checked expression.
  const cells = new Map<string, ArrayCell>();
  const arrays = (name: string): ArrayCell | undefined => cells.get(name);
  // Lengths of document arrays known from their text (#507), for the "always 0" warning on ==.
  const knownLengths = new Map<string, number>();
  const lengths = (name: string): number | undefined => knownLengths.get(name);
  const signatures = new Map<string, Signature | null>();
  const sigs: Signatures = fn => signatures.get(fn);
  const out: Raw[] = [];
  const failed = (r: Raw, found: Diagnostic[], array = false): void => {
    // A pattern's checks come before the name that carries them: back to the order they are written in (#844).
    const problems = r.kind === 'value' && r.checked ? [...found].sort((a, b) => a.span.start - b.span.start) : found;
    types.set(r.name, 'unknown');
    if (r.kind === 'function') signatures.set(r.name, null);
    out.push({ kind: 'broken', name: r.name, nameSpan: r.nameSpan, error: problems[0]!, ...(problems.length > 1 ? { more: problems.slice(1) } : {}), ...(r.kind === 'function' ? { function: true as const } : {}), ...(array ? { array: true as const } : {}) });
  };
  const tooLarge = (r: Raw, exprs: readonly Expr[], problems: Diagnostic[]): void => {
    if (countNodes(exprs) > MAX_RESOLVED_NODES)
      problems.push({ severity: 'error', span: r.nameSpan, message: `"${r.name}" is too large once its record fields are resolved (more than ${MAX_RESOLVED_NODES} steps)` });
  };
  for (const r of raws) {
    // A repeated name is reported as such and never analysed, but the checks it carries are for the whole pattern (#844).
    if (types.has(r.name) && r.kind === 'value' && r.checked && r.expr.kind === 'block') {
      const { problems } = resolveRecords({ ...r.expr, result: { kind: 'num', value: 0, span: r.nameSpan } }, doc, { sigs, arrays, lines });
      if (problems.length) {
        out.push({ kind: 'broken', name: r.name, nameSpan: r.nameSpan, error: problems[0]!, more: problems.slice(1) });
        continue;
      }
    }
    if (types.has(r.name) || r.kind === 'broken' || r.kind === 'record' || r.kind === 'array') {
      if (!types.has(r.name)) {
        types.set(r.name, 'unknown');
        if (r.kind === 'broken' && r.function) signatures.set(r.name, null);
      }
      out.push(r);
      continue;
    }
    const problems: Diagnostic[] = [];
    const number = (e: Expr): Expr => {
      const { result, problems: found } = resolveRecords(e, doc, { sigs, arrays, lines });
      problems.push(...found);
      return asNumber(result, problems);
    };
    /** A finite domain (#566): an array of numbers, written as a literal or read from a name. */
    const domainList = (e: Expr): Expr => {
      const { result, problems: found } = resolveRecords(e, doc, { sigs, arrays, lines });
      problems.push(...found);
      if (found.length) return e;
      if (result.t !== 'array') {
        if (result.t !== 'unknown') problems.push({ severity: 'error', span: e.span, message: `a domain is a list of numbers, such as in [10, 15, 20], or a range in a..b; this is ${result.t === 'record' ? 'a record' : result.t === 'string' ? 'a string' : 'a number'}` });
        return e;
      }
      const t = arrayType(result);
      if (t === 'empty') problems.push({ severity: 'error', span: e.span, message: 'a domain needs at least one value' });
      else if (t !== 'array') problems.push({ severity: 'error', span: e.span, message: `a domain is a list of numbers; this is an array of ${isRows(t) ? 'records' : t === 'strings' ? 'strings' : 'arrays'}` });
      return result.expr;
    };
    if (r.kind === 'assert') {
      // An assertion (#553) is a number, as a condition is; it names nothing, so a problem is reported directly.
      const expr = number(r.expr);
      tooLarge(r, [expr], problems);
      if (problems.length) { for (const d of problems) diagnostics.push(d); out.push({ ...r, failed: true }); continue; }
      out.push({ ...r, expr });
      continue;
    }
    if (r.kind === 'input') {
      // A list of allowed values that reads a name with an error, or one not defined above, says nothing about
      // the types: the names pass reports that name, and the input, which then has an error, stays untyped.
      let typed = true;
      const untypedList = (e: Expr, result: Resolved): boolean => {
        const refs = new Map<string, Span>();
        collectRefs(e, refs, [], { calls: [] });
        const open = result.t === 'unknown' || (result.t === 'array' && !!result.open)
          || [...refs.keys()].some(ref => !types.has(ref) && (constant(ref) === undefined || raws.some(d => d.name === ref)));
        if (open) typed = false;
        return open;
      };
      // The lists inside a constraint (#578).
      const lists: Expr[] = [];
      const constraint = r.constraint && replaceLists(r.name, r.constraint, (list): ListConstraint => {
        const { result, problems: found } = resolveRecords(list.expr, doc, { sigs, arrays, lines });
        problems.push(...found);
        const t = result.t === 'array' ? arrayType(result) : undefined;
        const open = found.length > 0 || untypedList(list.expr, result);
        if (t === 'empty') problems.push({ severity: 'error', span: list.expr.span, message: 'a domain needs at least one value' });
        else if (!open && t !== 'array' && t !== 'strings') problems.push({ severity: 'error', span: list.expr.span,
          message: `a domain inside a constraint lists numbers or strings, such as ["A", "B"]; this is ${t !== undefined ? `an array of ${isRows(t) ? 'records' : 'arrays'}` : result.t === 'record' ? 'a record' : result.t === 'string' ? 'a string' : list.expr.kind === 'none' ? 'none, a missing number' : 'a number'}` });
        const expr = result.t === 'array' ? result.expr : list.expr;
        lists.push(expr);
        return { kind: 'list', expr, of: t === 'strings' ? 'string' : 'number' };
      });
      // Resolve a literal as a whole so empty children can learn their element types from
      // siblings, using exactly the same rules as ordinary computed arrays and records.
      const list = r.default.kind === 'array' ? r.default : undefined;
      const { result, problems: found } = resolveRecords(r.default, doc, { sigs, arrays, lines });
      const domainResult = r.domain && (result.t === 'string' || result.t === 'record' || result.t === 'array')
        ? resolveRecords(r.domain, doc, { sigs, arrays, lines }) : undefined;
      const domainType = domainResult?.result.t === 'array' ? arrayType(domainResult.result) : undefined;
      const openDomain = !!r.domain && !!domainResult && !domainResult.problems.length && untypedList(r.domain, domainResult.result);
      const choices = (expected: Shape | 'string') => {
        if (!r.domain || !domainResult) return;
        const checked = domainResult;
        problems.push(...checked.problems);
        const t = domainType;
        if (openDomain) return checked.result.t === 'array' ? checked.result.expr : r.domain;
        if (!t || (expected === 'string' ? t !== 'strings' : !isRows(t) || sameShape(t.rows, expected))) {
          problems.push({ severity: 'error', span: r.domain.span, message: expected === 'string'
            ? 'a string domain needs a list of strings' : 'a domain cannot constrain a record input unless it lists records of the same shape' });
          return;
        }
        return checked.result.t === 'array' ? checked.result.expr : undefined;
      };
      if (result.t === 'string') {
        problems.push(...found);
        if (r.range || (r.constraint && r.constraint.kind !== 'string'))
          problems.push({ severity: 'error', span: r.default.span, message: 'a string input needs a string constraint or a list of strings' });
        const domain = choices('string');
        tooLarge(r, [result.expr, ...(domain ? [domain] : [])], problems);
        if (problems.length) { failed(r, problems); continue; }
        types.set(r.name, 'string');
        out.push({ ...r, text: true, default: result.expr, ...(domain ? { domain } : {}) });
        continue;
      }
      if (list || r.default.kind === 'record' || (result.t === 'record' && r.domain)) {
        problems.push(...found);
        if (!problems.length && (result.t === 'record' || result.t === 'array')) {
          // Resolve open [] leaves before the template closes them to numeric arrays.
          const refined = result.t === 'record' && isRows(domainType)
            ? { ...result, shape: refine(result.shape, domainType.rows) }
            : result.t === 'array' && arrayType(result) === 'empty' && domainType === 'strings'
              ? { t: 'array' as const, expr: result.expr, strings: true as const } : result;
          const inferred = refined.t === 'record' ? refined.shape : arrayType(refined);
          const declared = typed && constraint ? constraintType(constraint) : undefined;
          // The original array syntax (including bare []) remains a numeric sequence.
          const numeric = (inferred === 'array' || inferred === 'empty') && (!declared || declared === 'array');
          if (numeric && result.t === 'array') {
            const range = r.range ? { min: number(r.range.min), max: number(r.range.max) } : undefined;
            const domain = r.domain ? domainList(r.domain) : undefined;
            tooLarge(r, [result.expr, ...(range ? [range.min, range.max] : []), ...(domain ? [domain] : []), ...lists], problems);
            if (!problems.length) {
              const cell: ArrayCell = {};
              cells.set(r.name, cell);
              types.set(r.name, typed ? 'array' : 'unknown');
              out.push({ ...r, default: result.expr, ...(range ? { range } : {}), ...(domain ? { domain } : {}), ...(constraint ? { constraint } : {}), cell });
              continue;
            }
          } else {
            if (result.t === 'record') tooManyFields(r.name, result, problems);
            const domain = result.t === 'record' ? choices(result.shape) : inferred === 'strings' ? choices('string') : undefined;
            if (r.domain && result.t !== 'record' && inferred !== 'strings') problems.push({ severity: 'error', span: r.domain.span,
              message: 'a domain cannot constrain a structured array input' });
            if (r.range) problems.push({ severity: 'error', span: r.range.min.span,
              message: result.t === 'record' ? 'a numeric range cannot constrain a record input' : 'a numeric range cannot constrain a structured array input' });
            const template = !problems.length && inputTemplate(r.name, refined, typed ? constraint : undefined, problems);
            if (template && !problems.length) {
              tooLarge(r, [...template.leaves.map(([, e]) => e), ...(domain ? [domain] : []), ...lists], problems);
              if (!problems.length) {
                types.set(r.name, typed ? template.type : 'unknown');
                if (typed) for (const [path, entry] of template.arrays) {
                  types.set(path, entry.type);
                  cells.set(path, entry.cell);
                }
                out.push({ ...r, template, ...(domain ? { domain } : {}), ...(constraint ? { constraint } : {}) });
                continue;
              }
            }
          }
        }
        if (!problems.length) problems.push({ severity: 'error', span: r.default.span, message: 'invalid structured input default' });
        failed(r, problems, !!list);
        continue;
      }
      if (r.constraint && r.constraint.kind !== 'number')
        problems.push({ severity: 'error', span: r.default.span, message: 'a structured input constraint requires a matching array or record literal' });
      const computed = result.t === 'array';
      if (computed) problems.push({ severity: 'error', span: r.default.span, message: 'an array input\'s default is written as a list of constants, such as [10, 20] or []' });
      const def = computed ? r.default : number(r.default);
      const range = r.range ? { min: number(r.range.min), max: number(r.range.max) } : undefined;
      const domain = r.domain ? domainList(r.domain) : undefined;
      tooLarge(r, [def, ...(range ? [range.min, range.max] : []), ...(domain ? [domain] : [])], problems);
      if (problems.length) { failed(r, problems, computed); continue; }
      const bounds = { ...(range ? { range } : {}), ...(domain ? { domain } : {}) };
      types.set(r.name, 'number');
      out.push({ ...r, default: def, ...bounds });
      continue;
    }
    if (r.kind === 'function') {
      // Records in a function stay record values; its signature is checked at each call (#316).
      const { signature, body, problems: found } = inferFunction(r.name, r.nameSpan, r.params, r.body, doc, sigs, arrays, r.declaredParams?.map(literalType));
      problems.push(...found);
      tooLarge(r, [body], problems);
      if (problems.length || !signature) { failed(r, problems); continue; }
      types.set(r.name, 'unknown');
      signatures.set(r.name, signature);
      out.push({ ...r, body, signature });
      continue;
    }
    const { result, problems: found, warnings } = resolveRecords(r.expr, doc, { current: r.name, sigs, arrays, lengths, lines });
    problems.push(...found);
    for (const w of warnings) diagnostics.push({ ...w, name: r.name });
    if (r.binding !== undefined && result.t !== 'unknown' && !problems.length) {
      const expected = literalType(r.binding);
      const actual = result.t === 'record' ? result.shape : result.t === 'array' ? arrayType(result) : result.t;
      // Check partial bindings immediately, even if no call uses them yet.
      if (expected !== 'unknown') {
        const why = sameShape(new Map([['value', expected]]), new Map([['value', actual]]));
        if (why) {
          failed(r, [{ severity: 'error', span: r.span, message: `binding "${r.name}" must match its default: ${why}` }]);
          continue;
        }
      }
    }
    if (result.t === 'array') {
      // An array-valued name (#376) never becomes a result: its uses evaluate it (an arrayRef).
      tooLarge(r, [result.expr], problems);
      if (problems.length) { failed(r, problems); continue; }
      types.set(r.name, arrayType(result));
      const length = literalLength(result.expr, lengths);
      if (length !== undefined) knownLengths.set(r.name, length);
      const cell: ArrayCell = {};
      cells.set(r.name, cell);
      out.push({ kind: 'array', name: r.name, nameSpan: r.nameSpan, span: r.span, expr: result.expr, cell, ...arrayExtras(arrayType(result)) });
      continue;
    }
    if (result.t !== 'record') {
      tooLarge(r, [result.expr], problems);
      if (problems.length) { failed(r, problems); continue; }
      // A value whose type is unknown because it reads a name with an error stays unknown (#331),
      // so its readers get that error, not "is a number, not a record".
      types.set(r.name, result.t);
      if (result.t === 'unknown') untyped.add(r.name);
      out.push({ ...r, expr: result.expr, ...(result.t === 'string' ? { string: true as const } : {}) });
      continue;
    }
    const nested: [string, Shape][] = [];
    const fields = problems.length || tooManyFields(r.name, result, problems) ? [] : fieldsOf(r.name, result, nested);
    tooLarge(r, fields.map(([, e]) => e), problems);
    if (problems.length) { failed(r, problems); continue; }
    types.set(r.name, result.shape);
    out.push({ kind: 'record', name: r.name, nameSpan: r.nameSpan, span: r.span, shape: result.shape, nested });
    for (const [name, expr, array, string] of fields) {
      if (!array) { out.push({ kind: 'value', name, nameSpan: r.nameSpan, expr, span: r.span, record: r.name, ...(string ? { string: true as const } : {}) }); continue; }
      // An array field is a document array named `record.field` (CALC-NESTED milestone 4b), read where it is used.
      const cell: ArrayCell = {};
      cells.set(name, cell);
      types.set(name, arrayType(array));
      const length = literalLength(expr, lengths);
      if (length !== undefined) knownLengths.set(name, length);
      out.push({ kind: 'array', name, nameSpan: r.nameSpan, span: r.span, expr, cell, ...arrayExtras(arrayType(array)), record: r.name });
    }
  }
  return out;
}

/**
 * Parse calc blocks, in document order, into one program.
 * Rules: each name is defined once; an expression may use only names defined above it.
 */
/**
 * `line` (optional): the document line where a block's text starts, so an error inside a function
 * names the document line of its call (#286), as every line in a message is one (#772). Without it, lines count from
 * 1 in each block, and a message about another block names that block.
 * `module` (optional): the name of the host's module that the block holds; a message about the document names it instead of a line (#783).
 * `locale`: what `text` prints numbers with (#551), here and in every expression later compiled against the program;
 * give the one the host formats values with. Without it, en-US, never the environment's.
 */
export function parse(blocks: readonly { id: string; text: string; line?: number; module?: string }[], limits: Limits = DEFAULT_LIMITS, bindings?: ReadonlyMap<string, ArrayNormalizer>, locale?: string): Program {
  const diagnostics: Diagnostic[] = [];
  // A source block can occur in several flattened field definitions. Uses in any copy count,
  // including scope-only copies that retain discarded fields for validation (#325).
  const localKey = (span: Span): string => JSON.stringify([span.block, span.start, span.end]);
  const usedLocals = new Set<string>();
  const unusedLocals = new Map<string, Diagnostic>();
  // `params`: where a function's parameter patterns write their names (#809). Those are locals of
  // its body, but the author wrote them as parameters, so an unused one is warned about as such.
  const localContext = (name: string, params?: readonly Span[]): RefContext => ({
    onLocalUse: span => { usedLocals.add(localKey(span)); },
    onUnusedLocal: warning => {
      const key = localKey(warning.span!);
      if (unusedLocals.has(key)) return;
      const param = params?.some(s => localKey(s) === key) ? /^the local "([^"]+)"/.exec(warning.message)?.[1] : undefined;
      const diagnostic = { ...warning, ...(param !== undefined ? { message: `the parameter "${param}" is not used by ${name}` } : {}), name };
      unusedLocals.set(key, diagnostic); diagnostics.push(diagnostic);
    },
  });
  const total = blocks.reduce((n, b) => n + b.text.length, 0);
  const emptySpan: Span = { block: blocks[0]?.id ?? '', start: 0, end: 0, line: 1, column: 1 };
  if (total > limits.maxSourceLength) {
    diagnostics.push({ severity: 'error', message: `calc source is too long (${total} characters, limit ${limits.maxSourceLength})`, span: emptySpan });
    return { definitions: [], inputs: [], names: new Map(), broken: new Map(), diagnostics, ...(locale !== undefined ? { locale } : {}) };
  }
  const untyped = new Set<string>();
  const glues: Glue[] = [];
  const declared = new Set<string>();
  const modules = new Set<string>();
  const shadowed = new Set<string>();
  const calculators = new Map<string, Calculator>();
  const firstLine = (b: { line?: number }): number | undefined => Number.isSafeInteger(b.line) && b.line! >= 1 ? b.line : undefined;
  const moduleBlocks = new Map<string, string>(blocks.flatMap(b => b.module ? [[b.id, b.module] as const] : []));
  const lines: BlockLines = Object.assign(
    new Map(blocks.flatMap(b => { const line = firstLine(b); return line === undefined ? [] : [[b.id, line] as const]; })),
    moduleBlocks.size ? { modules: moduleBlocks } : {},
  );
  const parsed = blocks.flatMap(b => parseStatements(b.id, b.text, limits, diagnostics, firstLine(b) ?? 1, glues, declared, modules, shadowed, calculators, locale, b.module));
  const members = parsed.reduce((n, r) => n + (r.kind === 'function' ? r.memberCount ?? 0 : 0), 0);
  const raws = resolveDocument(parsed, diagnostics, untyped, lines);
  const definitionCount = raws.reduce((n, r) => n + 1 + (r.kind === 'input' ? r.template?.definitionCount ?? 0 : 0), members);
  if (definitionCount > limits.maxDefinitions) {
    diagnostics.push({ severity: 'error', message: `too many definitions (${definitionCount}, limit ${limits.maxDefinitions})`, span: emptySpan });
    return { definitions: [], inputs: [], names: new Map(), broken: new Map(), diagnostics, ...(locale !== undefined ? { locale } : {}) };
  }
  // Where each name is first defined, so "used before it is defined" can say where.
  const firstAt = new Map<string, Span>();
  for (const r of raws) if (!firstAt.has(r.name)) firstAt.set(r.name, r.nameSpan);

  const names = new Map<string, NameInfo>();
  const broken = new Map<string, Diagnostic>();
  const definitions: Definition[] = [];
  const metadataBudget = Budget.metadata(limits.maxSteps, limits.maxDepth * 5);
  const metadataProgram = growingProgram(names, metadataBudget);
  const documentLocals = new Map<string, Span>();
  const functions = new Map<string, UserFunction>();
  const records = new Map<string, Shape>();
  const arrays = new Map<string, Expr>();
  const rowShapes = new Map<string, Shape>();
  const strings = new Set<string>();
  const stringArrays = new Set<string>();
  const emptyArrays = new Set<string>();
  const nestedArrays = new Map<string, ArrayType>();
  // The document names each computed array reads, its arrays already expanded. An array name has no
  // session result, so a definition that reads it depends on these instead: otherwise a session
  // running the unsimplified program would never recompute the reader when an input changes.
  const arrayDeps = new Map<string, ReadonlySet<string>>();
  const expandArrays = (deps: Set<string>): Set<string> => {
    for (const name of [...deps]) {
      const through = arrayDeps.get(name);
      if (!through) continue;
      deps.delete(name);
      for (const d of through) deps.add(d);
    }
    return deps;
  };
  const recordInputs: RecordInput[] = [];
  const arrayInputs: ArrayInput[] = [];
  let arrayInputMembers = 0;
  /** Positions in `definitions` of each record's numeric fields. */
  const recordFields = new Map<string, number[]>();
  const maxNesting = MAX_NESTING;
  // Where numbers can be missing (#547), found name by name in document order. Without a `none` nothing can be.
  const missing = blocks.some(b => mentionsNone(b.text)) ? new MissingAnalysis() : undefined;
  const assertions: Assertion[] = [];
  const assertionSpans: Span[] = [];
  for (const r of raws) {
    // A local of a host's module must not take the place of the document's own local of that name (#783).
    const locals = moduleBlocks.has(r.nameSpan.block) ? new Map<string, Span>() : documentLocals;
    if (r.kind === 'assert') {
      assertionSpans.push(r.span);
      if (r.failed) continue;
      // Checked once the program is complete (#553); its names must be defined above it, like any definition's.
      const problems: Diagnostic[] = [];
      const refs = new Map<string, Span>();
      const calls: Call[] = [];
      const warnings: Diagnostic[] = [];
      collectRefs(r.expr, refs, problems, { warnings, locals, lines, calls });
      for (const w of warnings) diagnostics.push(w);
      for (const [ref, span] of refs) {
        if (names.get(ref)?.kind === 'function') { problems.push({ severity: 'error', span, message: functionAsValue(ref) }); continue; }
        if (names.has(ref) || (!firstAt.has(ref) && constant(ref) !== undefined)) continue;
        const later = firstAt.get(ref);
        problems.push({ severity: 'error', span, message: later ? `"${ref}" is used before it is defined${lineNote(later, span, lines)}` : unknownName(ref, span, locals, names, lines) });
      }
      checkCalls(calls, undefined, names, firstAt, functions, problems, lines);
      const bound = bindCalls(r.expr, functions, names);
      if (!problems.length) tooDeep(bound, calls, maxNesting, problems);
      if (!problems.length && missing) problems.push(...missing.require(bound, 'an assertion needs a number'));
      if (problems.length) diagnostics.push(...problems);
      // An assertion over a name with an error says nothing more: that error is already reported.
      else if (![...freeNames(refs.keys(), calls, functions)].some(name => broken.has(name))) assertions.push({ expr: bound, span: r.span, ...(r.message === undefined ? {} : { message: r.message }) });
      continue;
    }
    const prior = names.get(r.name);
    if (prior) {
      diagnostics.push({ severity: 'error', name: r.name, message: `"${r.name}" is already defined ${linePlace(prior.span, r.nameSpan, lines)}; each name is defined once`, span: r.nameSpan });
      if (r.kind === 'broken') for (const d of [r.error, ...(r.more ?? [])]) diagnostics.push({ ...d, name: r.name });
      continue;
    }
    if (constant(r.name) !== undefined) diagnostics.push({ severity: 'warning', name: r.name, message: `"${r.name}" shadows the built-in constant`, span: r.nameSpan });
    if (r.kind === 'array') {
      // Its uses read its expression (#376); check that expression's names and calls here, once.
      const problems: Diagnostic[] = [];
      const refs = new Map<string, Span>();
      const calls: Call[] = [];
      const warnings: Diagnostic[] = [];
      collectRefs(r.expr, refs, problems, { warnings, locals, lines, calls, ...localContext(r.name) });
      for (const w of warnings) diagnostics.push({ ...w, name: r.name });
      checkCalls(calls, undefined, names, firstAt, functions, problems, lines);
      for (const [ref, span] of refs) {
        if (names.has(ref)) continue;
        if (!firstAt.has(ref) && constant(ref) !== undefined) continue;
        const later = firstAt.get(ref);
        problems.push({ severity: 'error', name: r.name, span, message: ref === r.name ? `"${ref}" can't refer to itself` : later ? `"${ref}" is used before it is defined${lineNote(later, span, lines)}` : unknownName(ref, span, locals, names, lines) });
      }
      names.set(r.name, { kind: 'array', span: r.nameSpan, index: -1 });
      // Nothing can be added to an array later (single assignment), so `xs = []` stays empty (#388).
      // Private module defaults and bindings can be replaced by a call override.
      if (r.expr.kind === 'array' && !r.expr.items.length && !r.record && !r.name.includes('::'))
        diagnostics.push({ severity: 'warning', name: r.name, span: r.span, message: `"${r.name}" is always an empty array; [] is useful as a branch, such as if c then xs else []` });
      if (problems.length) { for (const d of problems) diagnostics.push({ ...d, name: r.name }); broken.set(r.name, { ...problems[0]!, name: r.name }); }
      else {
        // Calls bind to the functions visible here, and every use shares this one expression.
        const bound = bindCalls(r.expr, functions, names);
        arrays.set(r.name, bound);
        if (r.rows) rowShapes.set(r.name, r.rows);
        if (r.strings) stringArrays.add(r.name);
        if (r.empty) emptyArrays.add(r.name);
        if (r.of) nestedArrays.set(r.name, r.of);
        arrayDeps.set(r.name, expandArrays(freeNames(refs.keys(), calls, functions)));
        r.cell.expr = bound;
        if (missing) for (const d of missing.define(r.name, bound, bindingNeed(r.name))) diagnostics.push({ ...d, name: r.name });
      }
      continue;
    }
    if (r.kind === 'record') {
      names.set(r.name, { kind: 'record', span: r.nameSpan, index: -1 });
      records.set(r.name, r.shape);
      for (const [name, shape] of r.nested) records.set(name, shape);
      continue;
    }
    if (r.kind === 'broken') {
      for (const d of [r.error, ...(r.more ?? [])]) diagnostics.push({ ...d, name: r.name });
      names.set(r.name, { kind: r.function ? 'function' : r.array ? 'array' : 'value', span: r.nameSpan, index: -1 });
      broken.set(r.name, { ...r.error, name: r.name });
      continue;
    }
    if (r.kind === 'input') {
      const problems: Diagnostic[] = [];
      // An array input (#86) checks each member of its default as a scalar default is checked.
      const members = r.cell && r.default.kind === 'array' ? r.default.items : undefined;
      if (members && members.length > MAX_ARRAY_INPUT_LENGTH)
        problems.push({ severity: 'error', span: r.default.span, message: `an array input can have at most ${MAX_ARRAY_INPUT_LENGTH} members; the default has ${members.length}` });
      const expressions = problems.length ? [] : [...(r.template?.leaves.map(([, expr]) => expr) ?? members ?? [r.default]), ...(r.range ? [r.range.min, r.range.max] : [])];
      // Validate all source references before simplifying lazy branches. Only
      // preceding definitions are visible; an input default is never a fact.
      const warnings: Diagnostic[] = [];
      const lists: Expr[] = r.domain ? [r.domain] : [];
      if (r.constraint) replaceLists(r.name, r.constraint, list => { lists.push(list.expr); return list; });
      for (const expr of [...expressions, ...(problems.length ? [] : lists)]) {
        const refs = new Map<string, Span>();
        const calls: Call[] = [];
        collectRefs(expr, refs, problems, { warnings, locals, lines, calls, ...localContext(r.name) });
        checkCalls(calls, undefined, names, firstAt, functions, problems, lines);
        if (!problems.length) tooDeep(bindCalls(expr, functions, names), calls, maxNesting, problems);
        for (const [ref, span] of refs) {
          if (names.get(ref)?.kind === 'function') { problems.push({ severity: 'error', span, message: functionAsValue(ref) }); continue; }
          if (names.has(ref) || (!firstAt.has(ref) && constant(ref) !== undefined)) continue;
          const later = firstAt.get(ref);
          problems.push({ severity: 'error', span, message: ref === r.name ? `"${ref}" can't refer to itself`
            : later ? `"${ref}" is used before it is defined${lineNote(later, span, lines)}` : unknownName(ref, span, locals, names, lines) });
        }
      }
      // An input always has a value (#547): neither its default nor its range or domain can be missing.
      if (missing && !problems.length) {
        const ends = r.range ? 2 : 0;
        expressions.forEach((e, i) => problems.push(...missing.require(bindCalls(e, functions, names), i < expressions.length - ends ? 'an input always has a value' : 'a range needs numbers')));
        for (const list of lists) problems.push(...missing.require(bindCalls(list, functions, names), 'a domain lists numbers'));
      }
      for (const w of warnings) diagnostics.push({ ...w, name: r.name });
      const tooManySteps = `the calculation took too many steps (limit ${limits.maxSteps})`;
      // The definitions above, prepared; undefined once the budget for all input metadata is used up, which is then the problem (#673).
      const prepare = (span: Span): Program | undefined => {
        const program = metadataProgram(definitions);
        if (metadataBudget.remaining() >= 0) return program;
        problems.push({ severity: 'error', span, message: tooManySteps });
        return undefined;
      };
      const roles = [...(r.template ? r.template.leaves.map(([path]) => `default for ${path}`) : members ? members.map(() => 'default member') : ['default']), 'range start', 'range end'];
      const resolve = (expr: Expr, index: number): number | undefined => {
        // Preserve literal metadata even under a restrictive evaluation budget.
        if (expr.kind === 'num') return expr.value;
        if (expr.kind === 'neg' && expr.arg.kind === 'num') return -expr.arg.value;
        const prepared = prepare(expr.span);
        if (!prepared) return undefined;
        const result = simplifyExpression(prepared, bindCalls(expr, functions, names), metadataBudget);
        if (result.constant !== undefined && metadataBudget.remaining() >= 0 && (result.expr.sourceDepth ?? 0) <= limits.maxDepth * 5) return result.constant;
        // A closed expression the simplifier didn't fold: a comparison of records of unknown cost
        // (#328), or one that fails. Evaluate the prepared expression itself: its source still reads
        // names, which have no values here (#346). A value within the budget is a proven constant.
        const { source: _source, ...closed } = result.expr;
        const evaluated = !result.deps.size ? evaluateExpr(closed as Expr, () => undefined, metadataBudget) : undefined;
        if (evaluated?.kind === 'value' && metadataBudget.remaining() >= 0 && (result.expr.sourceDepth ?? 0) <= limits.maxDepth * 5) return evaluated.value;
        problems.push({ severity: 'error', span: evaluated?.kind === 'error' ? evaluated.span ?? expr.span : expr.span,
          message: evaluated?.kind === 'error' ? evaluated.message : metadataBudget.remaining() < 0 ? tooManySteps : notConstant(roles[index]!, result.deps, expr, names, prepared.definitions) });
        return undefined;
      };
      const resolveText = (expr: Expr): string | undefined => {
        if (expr.kind === 'str') return expr.value;
        const prepared = prepare(expr.span);
        if (!prepared) return undefined;
        const folded = simplifyExpression(prepared, bindCalls(expr, functions, names), metadataBudget);
        if (!folded.deps.size && folded.expr.kind === 'str' && (folded.expr.sourceDepth ?? 0) <= limits.maxDepth * 5 && metadataBudget.remaining() >= 0) return folded.expr.value;
        problems.push({ severity: 'error', span: expr.span, message: metadataBudget.remaining() < 0 ? tooManySteps : 'a string default must be constant' });
      };
      const mixed = problems.length ? [] : expressions.map((e, i) => r.text || r.template?.text.has(i) ? resolveText(e) : resolve(e, i));
      const values = mixed.map(v => typeof v === 'number' ? v : undefined);
      /**
       * The constant values a domain lists. Numeric domains supply analysis bounds. String and record domains
       * use exact choices. `leaf`: the list is a constraint's (#578), so its values are strings or numbers.
       */
      const resolveDomain = (expr: Expr, leaf = false): readonly number[] | readonly string[] | readonly InputRecord[] | undefined => {
        const composite = leaf || r.text || r.template !== undefined;
        /** Strings, or records without a missing number: the analysis has refused one (#547). */
        const exact = (items: readonly string[] | readonly InputRecord[]): readonly string[] | readonly InputRecord[] | undefined => {
          if (!items.length || items.length > MAX_DOMAIN_VALUES) {
            problems.push({ severity: 'error', span: expr.span, message: `a domain needs 1..${MAX_DOMAIN_VALUES} values` });
            return undefined;
          }
          const listed = new Set<string>();
          for (let i = 0; i < items.length; i++) {
            if (!leaf && r.template && !isArrayType(r.template.type)) {
              const checked = checkedValue(r.name, r.template.type, items[i]);
              if (typeof checked === 'string') {
                problems.push({ severity: 'error', span: expr.span, message: `domain choice ${i + 1}: ${checked}` });
                break;
              }
            }
            const key = inputKey(items[i]!);
            if (listed.has(key)) {
              problems.push({ severity: 'error', span: expr.kind === 'array' ? expr.items[i]?.span ?? expr.span : expr.span, message: `duplicate domain value at position ${i + 1}` });
              break;
            }
            listed.add(key);
          }
          // Strings that differ only in Unicode normalization stay distinct values, but look the same (#603).
          const spelled = new Map<string, number>();
          for (let i = 0; typeof items[0] === 'string' && !problems.length && i < items.length; i++) {
            const key = (items[i] as string).normalize('NFC'), first = spelled.get(key);
            if (first === undefined) { spelled.set(key, i); continue; }
            diagnostics.push({ severity: 'warning', name: r.name, span: expr.kind === 'array' ? expr.items[i]?.span ?? expr.span : expr.span,
              message: `domain values ${first + 1} and ${i + 1} are the same text after Unicode normalization (NFC) but are stored differently, so a reader can't tell them apart; keep one spelling` });
            break;
          }
          return items;
        };
        let items: readonly number[] | undefined;
        // Literal values need no evaluation, even under a restrictive budget.
        if (composite && expr.kind === 'array' && expr.items.length && expr.items.every(e => e.kind === 'str'))
          return exact(Object.freeze(expr.items.map(e => (e as { value: string }).value)));
        if (expr.kind === 'array' && expr.items.every(e => e.kind === 'num' || (e.kind === 'neg' && e.arg.kind === 'num')))
          items = expr.items.map(e => (e.kind === 'num' ? e.value : -(e as { arg: { value: number } }).arg.value));
        else {
          const prepared = prepare(expr.span);
          if (!prepared) return undefined;
          const bound = bindCalls(expr, functions, names);
          const result = simplifyExpression(prepared, bound, metadataBudget);
          // Used up by this list: its names were left in place, so what it depends on isn't known.
          if (metadataBudget.remaining() < 0) {
            problems.push({ severity: 'error', span: expr.span, message: tooManySteps });
            return undefined;
          }
          const arrayInput = [...result.deps].find(d => arrayInputs.some(i => i.name === d));
          if (result.deps.size) {
            problems.push({ severity: 'error', span: expr.span, message: arrayInput !== undefined ? `the domain depends on input "${arrayInput}"; input metadata must be a constant` : notConstant('domain', result.deps, expr, names, prepared.definitions) });
            return undefined;
          }
          // Evaluate the proven expression (a branch the analysis decided is gone), reading constants' values.
          const constants = prepared.definitions;
          const { source: _source, sourceCost: _cost, guards: _guards, sourceDepth, ...proven } = result.expr;
          if ((sourceDepth ?? 0) > limits.maxDepth * 5) {
            problems.push({ severity: 'error', span: expr.span, message: 'a domain needs constant numbers proven within calc limits' });
            return undefined;
          }
          const evaluated = evaluateArray(proven as Expr, name => {
            const info = names.get(name);
            const d = info && info.index >= 0 ? constants[info.index] : undefined;
            if (d?.kind === 'value' && d.expr.kind === 'str') return { kind: 'string', value: d.expr.value };
            if (d?.kind === 'value' && d.expr.kind === 'none') return { kind: 'none' };
            const value = d?.kind === 'value' && d.expr.kind === 'num' ? d.expr.value : info ? undefined : constant(name);
            return value === undefined ? undefined : { kind: 'value', value };
          }, metadataBudget, 'the domain');
          if (composite && evaluated.kind === 'array' && (evaluated.element === 'string' || evaluated.element === 'record'))
            return exact(evaluated.items as readonly string[] | readonly InputRecord[]);
          if (evaluated.kind === 'error' || evaluated.element !== undefined || metadataBudget.remaining() < 0) {
            problems.push({ severity: 'error', span: evaluated.kind === 'error' ? evaluated.span ?? expr.span : expr.span,
              message: evaluated.kind === 'error' ? evaluated.message : 'a domain needs constant numbers proven within calc limits' });
            return undefined;
          }
          items = evaluated.items as readonly number[]; // the analysis has refused a missing one (#547)
        }
        if (!items.length) { problems.push({ severity: 'error', span: expr.span, message: 'a domain needs at least one value' }); return undefined; }
        if (items.length > MAX_DOMAIN_VALUES) { problems.push({ severity: 'error', span: expr.span, message: `a domain can list at most ${MAX_DOMAIN_VALUES} values; this one has ${items.length}` }); return undefined; }
        const seen = new Set<number>();
        for (let i = 0; i < items.length; i++) {
          const v = items[i] === 0 ? 0 : items[i]!;
          if (seen.has(v)) {
            problems.push({ severity: 'error', span: expr.kind === 'array' ? expr.items[i]!.span : expr.span, message: `the domain lists ${v} more than once; each value is listed once` });
            return undefined;
          }
          seen.add(v);
        }
        return Object.freeze([...seen]);
      };
      const listed = r.domain && !problems.length ? resolveDomain(r.domain) : undefined;
      const [domain, choices] = typeof listed?.[0] === 'number' ? [listed as readonly number[]] : [undefined, listed as readonly string[] | readonly InputRecord[] | undefined];
      let allowed = 0;
      /** The hull of each numeric list in the constraint, by the path of its leaf. */
      const hulls = new Map<string, Range>();
      const constraint = r.constraint && replaceLists(r.name, r.constraint, ({ expr }, path): InputConstraint => {
        const none: InputConstraint = { kind: 'number' };
        if (problems.length) return none;
        const values = resolveDomain(expr, true);
        if (!values || problems.length) return none;
        if ((allowed += values.length) > MAX_CONSTRAINT_VALUES) {
          problems.push({ severity: 'error', span: expr.span, message: `the lists in the constraint of "${r.name}" can hold at most ${MAX_CONSTRAINT_VALUES} values together` });
          return none;
        }
        if (typeof values[0] === 'string') return { kind: 'string', size: { min: 0, max: MAX_STRING_BYTES }, values: new Set(values as readonly string[]) };
        const numbers = values as readonly number[];
        const range = { min: Math.min(...numbers), max: Math.max(...numbers) };
        hulls.set(path, range);
        return { kind: 'number', range, values: new Set(numbers) };
      });
      if (r.text) {
        const value = mixed[0];
        const issue = typeof value === 'string' && constraint ? checkConstraint(r.name, value, constraint) : undefined;
        if (!problems.length && (issue || (choices && !choices.some(item => item === value))))
          problems.push({ severity: 'error', span: r.default.span, message: issue ?? 'default is outside the string domain' });
        if (typeof value !== 'string' || problems.length) {
          for (const d of problems) diagnostics.push({ ...d, name: r.name });
          broken.set(r.name, { ...problems[0]!, name: r.name });
          names.set(r.name, { kind: 'input', span: r.nameSpan, index: -1 });
          continue;
        }
        names.set(r.name, { kind: 'input', span: r.nameSpan, index: definitions.length });
        strings.add(r.name);
        definitions.push({
          kind: 'input', text: true, name: r.name, default: value, span: r.span, deps: new Set(),
          ...(choices ? { choices: choices as readonly string[] } : {}),
          ...(constraint ? { constraint } : {}),
        });
        continue;
      }
      if (r.template) {
        const { type, spans, numeric, nested } = r.template;
        const array = isArrayType(type);
        names.set(r.name, { kind: array ? 'array' : 'record', span: r.nameSpan, index: -1 });
        const report = (message: string, path = r.name) =>
          problems.push({ severity: 'error', span: spans.get(path) ?? r.default.span, message });
        const normalize = bindings?.get(r.name);
        if (normalize && (type !== 'strings' || !normalize.strings))
          report('selection controls require an array of numbers' + (normalize.strings ? ' or strings' : ''));
        let value = problems.length ? undefined : checkedValue(r.name, type, r.template.build(mixed as (string | number)[]));
        if (typeof value === 'string') report(value);
        if (value !== undefined && typeof value !== 'string') {
          if (constraint) {
            let at = r.name;
            const error = checkConstraint(r.name, value, constraint, path => { at = path; });
            if (error) report(error, at);
          }
          if (choices) {
            if (type === 'strings') {
              if ((value as readonly string[]).some(item => !(choices as readonly string[]).includes(item)))
                report('default member is outside the string domain');
            } else {
              const record = value;
              if (!choices.some(item => sameInput(item, record))) report('default is outside the record domain');
            }
          }
          if (!problems.length && normalize?.strings) {
            const items = [...value as readonly string[]];
            const problem = normalize.strings(items);
            if (problem) report(problem.message, `${r.name}[${problem.index}]`);
            else value = Object.freeze(items);
          }
          if (arrayInputMembers + inputMembers(value) > MAX_ARRAY_INPUT_TOTAL)
            report(`array inputs can hold at most ${MAX_ARRAY_INPUT_TOTAL} members in one document`);
        }
        if (problems.length || value === undefined || typeof value === 'string') {
          for (const d of problems) diagnostics.push({ ...d, name: r.name });
          const error = { ...problems[0]!, name: r.name };
          broken.set(r.name, error);
          for (const path of [...numeric.keys(), ...r.template.arrays.keys()]) {
            names.set(path, { kind: numeric.has(path) ? 'value' : 'array', span: r.nameSpan, index: -1 });
            broken.set(path, error);
          }
          continue;
        }
        arrayInputMembers += inputMembers(value);
        const meta = { name: r.name, span: r.span, ...(constraint ? { constraint } : {}) };
        if (isArrayType(type)) arrayInputs.push({ ...meta, type, ...(normalize ? { normalize } : {}), ...(choices ? { choices: choices as readonly string[] } : {}), default: value as InputArray });
        else {
          records.set(r.name, type);
          for (const [name, child] of nested) records.set(name, child);
          recordInputs.push({ ...meta, ...(choices ? { choices: choices as readonly InputRecord[] } : {}), shape: type, default: value as InputRecord });
        }
        for (const [name, { index, range = hulls.get(name) }] of numeric) {
          const span = spans.get(name)!;
          names.set(name, { kind: 'input', span, index: definitions.length });
          if (r.template.text.has(index)) {
            strings.add(name);
            definitions.push({ kind: 'input', text: true, record: r.name, name, default: mixed[index] as string, span, deps: new Set() });
          } else definitions.push({ kind: 'input', record: r.name, name, default: values[index]!, ...(range ? { range } : {}), span, deps: new Set() });
        }
        for (const [name, { type: t, cell }] of r.template.arrays) {
          const span = name === r.name ? r.nameSpan : spans.get(name)!;
          names.set(name, { kind: 'array', span, index: -1 });
          const read: Expr = { kind: 'ref', name, span };
          arrays.set(name, read);
          cell.expr = read;
          if (t === 'strings') stringArrays.add(name);
          if (isRows(t)) rowShapes.set(name, t.rows);
          if (isArrays(t)) nestedArrays.set(name, t.of);
        }
        continue;
      }
      const count = members?.length ?? 1;
      const def = values[0];
      const [lo, hi] = [values[count], values[count + 1]];
      // A domain's hull is its range (#566): analyses that read ranges see its smallest and largest value.
      const range = r.range && lo !== undefined && hi !== undefined ? { min: lo, max: hi }
        : domain ? { min: Math.min(...domain), max: Math.max(...domain) } : undefined;
      if (range && range.min > range.max) problems.push({ severity: 'error', span: r.range!.min.span, message: `the range ${range.min}..${range.max} is empty` });
      const bounds = { ...(range ? { range } : {}), ...(domain ? { domain } : {}) };
      if (members && r.cell) {
        const normalize = bindings?.get(r.name);
        const defaults = values.slice(0, members.length);
        // Check constraints in source order before a selection binding sorts the members.
        if (!problems.length && constraint) {
          let at = r.default.span;
          const error = checkConstraint(r.name, defaults as number[], constraint, path => {
            const index = /\[(\d+)\]$/.exec(path)?.[1];
            if (index !== undefined) at = members[Number(index)]?.span ?? at;
          });
          if (error) problems.push({ severity: 'error', span: at, message: error });
        }
        const chosen = problems.length ? undefined : arrayInputDefault(members, defaults, range, problems, normalize, domain);
        if (chosen && arrayInputMembers + chosen.length > MAX_ARRAY_INPUT_TOTAL)
          problems.push({ severity: 'error', span: r.default.span, message: `array inputs can hold at most ${MAX_ARRAY_INPUT_TOTAL} members in one document` });
        names.set(r.name, { kind: 'array', span: r.nameSpan, index: -1 });
        if (problems.length || !chosen) {
          for (const d of problems) diagnostics.push({ ...d, name: r.name });
          if (problems[0]) broken.set(r.name, { ...problems[0], name: r.name });
          continue;
        }
        arrayInputMembers += chosen.length;
        // A read of the input is a read of its name: it stays live through simplification, and its
        // readers depend on it.
        const read: Expr = { kind: 'ref', name: r.name, span: r.nameSpan };
        arrays.set(r.name, read);
        r.cell.expr = read;
        arrayInputs.push({ name: r.name, default: chosen, ...(constraint ? { constraint } : {}), ...(normalize ? { normalize } : {}), ...bounds, span: r.span });
        continue;
      }
      if (def !== undefined && domain) { if (!domain.includes(def)) problems.push({ severity: 'error', span: r.default.span, message: `the default ${def} is not in the domain ${formatDomain(domain)}` }); }
      else if (def !== undefined && range && (def < range.min || def > range.max)) problems.push({ severity: 'error', span: r.nameSpan, message: `the default ${def} is outside ${range.min}..${range.max}` });
      if (problems.length || def === undefined) {
        names.set(r.name, { kind: 'input', span: r.nameSpan, index: -1 });
        for (const d of problems) diagnostics.push({ ...d, name: r.name });
        broken.set(r.name, { ...problems[0]!, name: r.name });
        continue;
      }
      names.set(r.name, { kind: 'input', span: r.nameSpan, index: definitions.length });
      definitions.push({ kind: 'input', name: r.name, default: def, ...bounds, span: r.span, deps: new Set() });
      continue;
    }
    const refs = new Map<string, Span>();
    const problems: Diagnostic[] = [];
    const warnings: Diagnostic[] = [];
    const calls: Call[] = [];
    const scope = r.kind === 'function' ? functionScope(r, problems) : undefined;
    collectRefs(r.kind === 'function' ? r.body : r.expr, refs, problems, { warnings, locals, lines, calls, ...localContext(r.name, r.kind === 'function' ? r.patternNames : undefined), ...(scope ? { scope } : {}) });
    if (r.kind === 'function') {
      r.params.forEach((param, i) => {
        if (!param.startsWith('$') && !param.startsWith(UNREAD) && !scope!.used.has(param) && scope!.names.get(param) === r.paramSpans[i])
          warnings.push({ severity: 'warning', span: r.paramSpans[i]!, message: `the parameter "${param}" is not used by ${r.name}` });
      });
    }
    for (const w of warnings) diagnostics.push({ ...w, name: r.name });
    for (const [ref, span] of refs) {
      if (names.has(ref)) {
        if (names.get(ref)!.kind === 'function') problems.push({ severity: 'error', name: r.name, span, message: functionAsValue(ref) });
        continue;
      }
      if (!firstAt.has(ref) && constant(ref) !== undefined) { refs.delete(ref); continue; }
      const later = firstAt.get(ref);
      problems.push({
        severity: 'error', name: r.name, span,
        message: ref === r.name ? `"${ref}" can't refer to itself`
          : later ? `"${ref}" is used before it is defined${lineNote(later, span, lines)}`
          : unknownName(ref, span, locals, names, lines),
      });
    }
    checkCalls(calls, r.kind === 'function' ? r.name : undefined, names, firstAt, functions, problems, lines);
    const bound = bindCalls(r.kind === 'function' ? r.body : r.expr, functions, names);
    const depth = nesting(bound, new Map(r.kind === 'function' ? r.params.map(param => [param, 0]) : []));
    if (r.kind === 'function' && !problems.length && depth > maxNesting) problems.push({ severity: 'error', name: r.name, span: r.nameSpan, message: `${r.name} nests too deeply with the functions it calls (${depth} levels, limit ${maxNesting})` });
    if (r.kind === 'value' && !problems.length) tooDeep(bound, calls, maxNesting, problems);
    const kind = r.kind === 'function' ? 'function' : 'value';
    if (problems.length) {
      names.set(r.name, { kind, span: r.nameSpan, index: -1 });
      for (const d of problems) diagnostics.push({ ...d, name: r.name });
      broken.set(r.name, { ...problems[0]!, name: r.name });
      continue;
    }
    if (r.kind === 'function') {
      names.set(r.name, { kind, span: r.nameSpan, index: -1 });
      functions.set(r.name, { name: r.name, params: r.params.map(p => p.startsWith(UNREAD) ? (isPlaceholder(p) ? PLACEHOLDER : '{ … }') : p), binders: r.params, paramSpans: r.paramSpans, body: bound, span: r.span, free: freeNames(refs.keys(), calls, functions), depth, ...(r.signature ? { signature: r.signature } : {}), ...(r.declaredParams?.length ? { moduleInputs: r.declaredParams.length } : {}) });
      if (missing) for (const d of missing.defineFunction(functions.get(r.name)!)) diagnostics.push({ ...d, name: r.name });
      continue;
    }
    names.set(r.name, { kind, span: r.nameSpan, index: definitions.length });
    if (r.kind === 'value' && r.record) recordFields.set(r.record, [...(recordFields.get(r.record) ?? []), definitions.length]);
    if (r.string) strings.add(r.name);
    definitions.push({ kind: 'value', ...(r.string ? { string: true as const } : {}), name: r.name, expr: bound, span: r.span, deps: expandArrays(freeNames(refs.keys(), calls, functions)) });
    if (missing) for (const d of missing.define(r.name, bound, bindingNeed(r.name))) diagnostics.push({ ...d, name: r.name });
  }
  // A record's fields share their source dependencies (#298): what reads one field reads the
  // record as written, so a control label (#128) can't take a constant field of a record that
  // also holds an input. Simplification still computes each field's own, narrower dependencies.
  for (const indices of recordFields.values()) {
    const deps = new Set<string>();
    for (const i of indices) for (const d of definitions[i]!.deps) deps.add(d);
    for (const i of indices) definitions[i] = { ...definitions[i]!, deps };
  }
  const suppressed = new Set([...unusedLocals].filter(([key]) => usedLocals.has(key)).map(([, diagnostic]) => diagnostic));
  // The names of one destructuring (#357) share their source expression: report its problem once.
  const reported = new Set<string>();
  const once = (d: Diagnostic): boolean => {
    const key = JSON.stringify([d.severity, d.message, d.span ? localKey(d.span) : '']);
    if (reported.has(key)) return false;
    reported.add(key);
    return true;
  };
  const textInputs = definitions.filter((d): d is Extract<Definition, { text: true }> => d.kind === 'input' && !!d.text && !d.record);
  const program = simplifyProgram({ definitions, ...(locale !== undefined ? { locale } : {}), ...(calculators.size ? { moduleCalls: calculators } : {}), ...(textInputs.length ? { textInputs } : {}), inputs: definitions.filter((d): d is Extract<Definition, { kind: 'input'; default: number }> => d.kind === 'input' && !d.text && !d.record), functions, ...(records.size ? { records } : {}), ...(arrays.size ? { arrays } : {}), ...(arrayDeps.size ? { arrayDeps } : {}), ...(rowShapes.size ? { rowShapes } : {}), ...(strings.size ? { strings } : {}), ...(stringArrays.size ? { stringArrays } : {}), ...(emptyArrays.size ? { emptyArrays } : {}), ...(nestedArrays.size ? { nestedArrays } : {}), ...(arrayInputs.length ? { arrayInputs } : {}), ...(recordInputs.length ? { recordInputs } : {}), ...(untyped.size ? { untyped } : {}), ...(assertionSpans.length ? { assertions: assertionSpans } : {}), ...(missing ? { optional: new Set([...missing.names.keys()].filter(name => !/[@:]/.test(name))) } : {}), names, broken, diagnostics: diagnostics.filter(d => !suppressed.has(d) && once(d)).map(d => withGlueHint(d, glues)) }, new Budget(DEFAULT_LIMITS.maxSteps, undefined, true));
  if (missing) keepAnalysis(program, missing);
  // Index checks from the length analysis (CALC-NESTED "Checks"): diagnostics only, evaluation is unchanged.
  (program.diagnostics as Diagnostic[]).push(...checkLengths(program));
  for (const a of assertions) (program.diagnostics as Diagnostic[]).push(...checkAssertion(program, a, limits));
  return program;
}

/** Why the value bound to a module's input (`order::price`, #611) must be present (#547); undefined for any other name. */
function bindingNeed(name: string): string | undefined {
  const at = name.indexOf('::');
  return at < 0 || name.includes('::default::') ? undefined : `the input "${name.slice(at + 2)}" of ${name.slice(0, at)} needs a value`;
}

/** A checked `assert` (#553): its expression, calls bound, waiting for the complete program. */
type Assertion = { expr: Expr; span: Span; message?: string };

/** Text as one unambiguous line: control characters, line separators and bidirectional controls are written as escapes. */
function visible(text: string): string {
  return text.replace(/[\u0000-\u001f]/g, c => JSON.stringify(c).slice(1, -1))
    .replace(/[\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

/**
 * Check an assertion (#553) against the complete program, within its own budget. It must fold to a
 * constant: nonzero passes and says nothing; 0, an error value or a live result is a positioned
 * error. A budget that runs out leaves it unchecked, with a warning. Nothing is added to the
 * program: an assertion is never evaluated for readers and never narrows what later code knows.
 * With a message (#595), a failure says it first and the detail after it in parentheses.
 */
function checkAssertion(program: Program, a: Assertion, limits: Limits): Diagnostic[] {
  const maxDepth = limits.maxDepth * 5;
  const unchecked = (): Diagnostic[] => [{ severity: 'warning', span: a.span, message: `the assertion could not be checked within calc limits (${pageStepsUsed() >= 1 ? 'of the whole page' : `${limits.maxSteps} steps`})` }];
  const head = `assertion failed${a.message === undefined ? '' : `: ${visible(a.message)}`}`;
  let exhausted = false;
  const fold = (e: Expr): { value?: number; text?: string; error?: Extract<Result, { kind: 'error' }>; deps?: ReadonlySet<string> } => {
    // Simplification proves most assertions without running them; it has a budget of its own.
    const trial = new Budget(limits.maxSteps, maxDepth);
    const result = simplifyExpression(program, e, trial);
    if (trial.remaining() >= 0) {
      if (result.constant !== undefined && (result.expr.sourceDepth ?? 0) <= maxDepth) return { value: result.constant };
      if (result.deps.size) return { deps: result.deps };
    }
    // Otherwise run it as written, within the assertion's own budget, reading the proven constants.
    // A document name that is not one makes it live.
    let live: string | undefined;
    const lookup = (name: string): import('./types.js').ScalarResult | undefined => {
      const info = program.names.get(name);
      if (!info) return undefined;
      const d = info.index >= 0 ? program.definitions[info.index] : undefined;
      if (d?.kind === 'value' && d.expr.kind === 'num') return { kind: 'value', value: d.expr.value };
      if (d?.kind === 'value' && d.expr.kind === 'str') return { kind: 'string', value: d.expr.value };
      if (d?.kind === 'value' && d.expr.kind === 'none') return { kind: 'none' };
      live ??= name;
      return { kind: 'error', message: `"${name}" is not a constant` };
    };
    const budget = new Budget(limits.maxSteps, maxDepth);
    const evaluated = evaluateDisplay(e, lookup, budget);
    if (live !== undefined) return { deps: new Set([live]) };
    if (budget.remaining() < 0 || (evaluated.kind === 'error' && /^the calculation (took too many steps|is nested too deeply)/.test(evaluated.message))) { exhausted = true; return {}; }
    if (evaluated.kind === 'string') return { text: evaluated.value };
    if (evaluated.kind === 'none') return { error: { kind: 'error', message: 'the result is missing', span: e.span } };
    return evaluated.kind === 'value' ? { value: evaluated.value } : { error: evaluated };
  };
  const { value, error, deps } = fold(a.expr);
  if (exhausted) return unchecked();
  if (deps) {
    const arrayInput = [...deps].find(d => program.arrayInputs?.some(i => i.name === d));
    const input = arrayInput ?? [...deps].map(d => inputBehind(d, program.names, program.definitions)).find(n => n !== undefined);
    return [{ severity: 'error', span: a.expr.span, message: `assert needs a constant expression; this one depends on ${input !== undefined ? `input "${input}"` : `"${[...deps][0]}", which is not a proven constant`}` }];
  }
  if (error) {
    // An index outside its array is reported with the length analysis's wording (CALC-NESTED "Checks").
    const index = /^(index |an index must)/.test(error.message) ? checkIndexes(program, a.expr).find(d => d.severity === 'error') : undefined;
    const why = index ?? error;
    // Inside a function, the error is at the assertion; the message says where (#286).
    const within = why.span && why.span.block === a.expr.span.block && why.span.start >= a.expr.span.start && why.span.end <= a.expr.span.end;
    return [{ severity: 'error', span: within ? why.span! : a.expr.span, message: a.message === undefined ? `${head}: ${why.message}` : `${head} (${why.message})` }];
  }
  if (value === undefined) return unchecked();
  if (value !== 0) return [];
  // A failed comparison says what each side is, when both are constants.
  const e = a.expr;
  let detail = '';
  if (e.kind === 'bin' && ['==', '!=', '<', '<=', '>', '>='].includes(e.op)) {
    const describe = (side: Expr): string | number | undefined => {
      const { value, text } = fold(side);
      if (text === undefined) return value;
      // Keep one-line diagnostics bounded and unambiguous, without splitting a surrogate pair.
      const chars = Array.from(text);
      const quoted = visible(JSON.stringify(chars.slice(0, 64).join('')));
      return chars.length > 64 ? quoted + '…' : quoted;
    };
    const left = describe(e.left), right = describe(e.right);
    if (left !== undefined && right !== undefined) detail = ` (the left side is ${left}, the right side is ${right})`;
  }
  return [{ severity: 'error', span: e.span, message: `${head}${detail}` }];
}

/** Rewrite free names before resolution, respecting parameters, locals and loop variables. */
type NameRewrite = {
  ref(e: Extract<Expr, { kind: 'ref' }>): Expr;
  call?(e: Extract<Expr, { kind: 'call' }>, bound: ReadonlySet<string>): string | Extract<Expr, { kind: 'call' }>;
};
function rewriteNames(e: Expr, scope: NameRewrite, bound: ReadonlySet<string> = new Set()): Expr {
  const sub = (x: Expr): Expr => rewriteNames(x, scope, bound);
  switch (e.kind) {
    case 'str': case 'num': case 'none':
    case 'skip':
    case 'arrayRef': return e; // the array reads document names, never scoped constants (#376)
    case 'coalesce': return { ...e, left: sub(e.left), right: sub(e.right) };
    case 'ref': return bound.has(e.name) ? e : scope.ref(e);
    case 'neg':
    case 'not': return { ...e, arg: sub(e.arg) };
    case 'call': {
      const call = { ...e, args: e.args.map(sub) };
      const target = scope.call?.(call, bound) ?? e.fn;
      return typeof target === 'string' ? { ...call, fn: target } : target;
    }
    case 'if': return { ...e, args: e.args.map(sub) };
    case 'bin': return { ...e, left: sub(e.left), right: sub(e.right) };
    case 'record': return { ...e, fields: e.fields.map(f => ({ ...f, expr: sub(f.expr) })) };
    case 'with': return { ...e, base: sub(e.base), rec: sub(e.rec) };
    case 'field': return { ...e, of: sub(e.of) };
    case 'index': return { ...e, of: sub(e.of), index: sub(e.index) };
    case 'array': return { ...e, items: e.items.map(sub) };
    case 'for': {
      const inner = new Set(bound).add(e.name);
      return { ...e, source: sub(e.source), ...(e.filter ? { filter: rewriteNames(e.filter, scope, inner) } : {}), body: rewriteNames(e.body, scope, inner) };
    }
    case 'loop': {
      const inner = new Set(bound).add(e.state).add(e.name);
      return { ...e, init: sub(e.init), over: sub(e.over), body: rewriteNames(e.body, scope, inner) };
    }
    case 'block': {
      const inner = new Set(bound);
      // Even a later definition hides the outer name throughout its block.
      for (const d of e.defs) inner.add(d.name);
      const defs = e.defs.map(d => ({ ...d, expr: rewriteNames(d.expr, scope, inner) }));
      return { ...e, defs, result: rewriteNames(e.result, scope, inner) };
    }
  }
}

/**
 * Parse a single expression (for bindings such as :value[expr] or {{expr}}) against a program's names. A
 * number that can be missing (#547) is an error unless the host says with `missing` that it can show one;
 * `missing` in the result is then set when it can be.
 */
export function parseExpression(program: Program, text: string, id = 'expression', limits: Limits = DEFAULT_LIMITS, constants?: ReadonlyMap<string, number>, display = false, missing = false):
  { expr?: Expr; string?: true; missing?: true; deps: ReadonlySet<string>; sourceDeps: ReadonlySet<string>; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  let string = false;
  // Newlines continue a one-line binding, except inside a block, where they separate statements.
  let braces = 0;
  const tokens = tokenize(id, text).filter(t => {
    if (t.t === 'op' && t.value === '{') braces++;
    else if (t.t === 'op' && t.value === '}') braces = Math.max(0, braces - 1);
    return t.t !== 'nl' || braces > 0;
  });
  const p = new ExprParser(tokens, limits.maxDepth, undefined, program.moduleCalls, program.locale);
  let expr: Expr;
  try {
    expr = p.expr();
    if (!p.atEnd()) throw new ParseError('unexpected text after the expression', p.peek().span);
  } catch (e) {
    if (!(e instanceof ParseError)) throw e;
    return { deps: new Set(), sourceDeps: new Set(), diagnostics: [{ severity: 'error', message: e.message, span: e.span }] };
  }
  {
    // Records (#298): a binding shows a number, so a record must be read through a field.
    const doc: DocTypes = name => constants?.has(name) ? 'number' : program.records?.get(name)
      ?? (program.strings?.has(name) ? 'string' : arrayTypeOf(program, name))
      ?? (program.broken.has(name) || program.untyped?.has(name) ? 'unknown' : program.names.has(name) ? (program.names.get(name)!.kind === 'function' ? 'unknown' : 'number') : undefined);
    const { result, problems } = resolveRecords(expr, doc, { sigs: signaturesOf(program), arrays: name => {
      const expr = constants?.has(name) ? undefined : program.arrays?.get(name);
      return expr ? { expr } : undefined;
    } });
    if (display && result.t === 'string') { expr = result.expr; string = true; }
    else expr = asNumber(result, problems);
    if (!problems.length && countNodes([expr]) > MAX_RESOLVED_NODES)
      problems.push({ severity: 'error', span: expr.span, message: `the expression is too large once its record fields are resolved (more than ${MAX_RESOLVED_NODES} steps)` });
    if (problems.length) return { deps: new Set(), sourceDeps: new Set(), diagnostics: problems };
  }
  const refs = new Map<string, Span>();
  const locals = new Map<string, Span>();
  const calls: Call[] = [];
  // Hosts show a binding's first diagnostic as its error, so unused-local warnings are not returned here.
  collectRefs(expr, refs, diagnostics, { locals, calls });
  // Scoped constants shadow program names, but not block locals: substitute only free references, after scope checks.
  if (constants && !diagnostics.length) {
    try { expr = rewriteNames(expr, { ref(e) {
      const value = constants.get(e.name);
      if (value === undefined) return e;
      if (!Number.isFinite(value)) throw new ParseError('scoped constant must be finite', e.span);
      return { kind: 'num', value, span: e.span };
    } }); }
    catch (e) {
      if (!(e instanceof ParseError)) throw e;
      return { deps: new Set(), sourceDeps: new Set(), diagnostics: [{ severity: 'error', message: e.message, span: e.span }] };
    }
    for (const ref of constants.keys()) refs.delete(ref);
  }
  for (const [ref] of refs) if (!program.names.has(ref) && constant(ref) !== undefined) refs.delete(ref);
  for (const [ref, span] of refs) {
    if (!program.names.has(ref)) diagnostics.push({ severity: 'error', message: unknownName(ref, span, locals, program.names), span });
    else if (program.names.get(ref)!.kind === 'function') diagnostics.push({ severity: 'error', message: functionAsValue(ref), span });
  }
  checkCalls(calls, undefined, program.names, new Map(), program.functions ?? new Map(), diagnostics);
  const bound = bindCalls(expr, program.functions, program.names);
  if (!diagnostics.length) tooDeep(bound, calls, MAX_NESTING, diagnostics);
  const sourceDeps = freeNames(refs.keys(), calls, program.functions);
  if (diagnostics.length) return { deps: sourceDeps, sourceDeps, diagnostics };
  const checked = missingIn(program, text)?.expression(bound, missing ? {} : { need: 'a value is needed here' });
  if (checked?.diagnostics.length) return { deps: sourceDeps, sourceDeps, diagnostics: checked.diagnostics };
  const prepared = simplifyExpression(program, bound);
  return { expr: prepared.expr, ...(string ? { string: true as const } : {}), ...(checked && checked.value !== PRESENT ? { missing: true as const } : {}), deps: prepared.deps, sourceDeps, diagnostics };
}

/** What a row expression is (#365): a number, a record of this shape, or unknown (it reads a name with an error). */
export type RowType = 'number' | 'unknown' | Shape;

/**
 * Parse one expression of a row generator (#365) against a program's names. `scope` binds a name
 * (`row`) to a value of the given type at run time; block locals shadow it, and it shadows a
 * document name of the same name. With `record`, the result may be a record (the `from` and `next`
 * expressions): it is returned as one run-time record expression, with its type. Without, it must
 * be a number. With `array` (the `rows` expression, #517), the result must be an array, and `type`
 * is its element type ('unknown' for `[]`). `unbound`: the message for a free reference to that
 * name when nothing binds it.
 *
 * The expression is not simplified: it is evaluated as written, with calls bound to their
 * functions, and its dependencies are every document name it can read.
 */
export function parseRowExpression(program: Program, text: string, options: { id?: string; limits?: Limits; scope?: { name: string; type: RowType; conflict?: string }; record?: boolean; array?: boolean; display?: boolean; unbound?: { name: string; message: string } } = {}):
  { expr?: Expr; string?: true; type: RowType; deps: ReadonlySet<string>; diagnostics: Diagnostic[] } {
  const { id = 'row', limits = DEFAULT_LIMITS, scope } = options;
  const fail = (diagnostics: Diagnostic[]) => ({ type: 'unknown' as const, deps: new Set<string>(), diagnostics });
  let braces = 0;
  const tokens = tokenize(id, text).filter(t => {
    if (t.t === 'op' && t.value === '{') braces++;
    else if (t.t === 'op' && t.value === '}') braces = Math.max(0, braces - 1);
    return t.t !== 'nl' || braces > 0;
  });
  const p = new ExprParser(tokens, limits.maxDepth, undefined, program.moduleCalls, program.locale);
  let expr: Expr;
  try {
    expr = p.expr();
    if (!p.atEnd()) throw new ParseError('unexpected text after the expression', p.peek().span);
  } catch (e) {
    if (!(e instanceof ParseError)) throw e;
    return fail([{ severity: 'error', message: e.message, span: e.span }]);
  }
  let string = false;
  let type: RowType = 'number';
  {
    // Array-valued document names (#376) are typed as arrays, as in bindings, so a row or a cell that reads
    // one gets the array message ("use sum(…), …") rather than "unknown name" (#378 integration).
    const doc: DocTypes = name => program.records?.get(name)
      ?? (program.strings?.has(name) ? 'string' : arrayTypeOf(program, name))
      ?? (program.broken.has(name) || program.untyped?.has(name) ? 'unknown' : program.names.has(name) ? (program.names.get(name)!.kind === 'function' ? 'unknown' : 'number') : undefined);
    const arrays = (name: string) => { const e = program.arrays?.get(name); return e ? { expr: e } : undefined; };
    const { result, problems } = resolveRecords(expr, doc, { sigs: signaturesOf(program), arrays, ...(scope ? { scoped: new Map<string, Type>([[scope.name, scope.type]]) } : {}) });
    if (options.array) {
      if (result.t === 'array' && arrayType(result) === 'strings') {
        return fail([{ severity: 'error', span: expr.span, message: 'rows needs numbers or records; wrap each string in a record' }]);
      } else if (result.t === 'array' && isArrays(arrayType(result))) {
        // A table row is a number or a record (milestone 4c): name a reduction of each element instead.
        problems.push({ severity: 'error', span: expr.span, message: 'rows needs an array of numbers or of records; this is an array of arrays: give each row a number or a record, such as for row in … do { total: sum(row) }' });
        expr = { kind: 'num', value: 0, span: expr.span };
      } else if (result.t === 'array') { expr = result.expr; const t = arrayType(result); type = isRows(t) ? t.rows : t === 'empty' ? 'unknown' : 'number'; }
      else if (result.t === 'unknown') { expr = result.expr; type = 'unknown'; }
      else {
        problems.push({ severity: 'error', span: expr.span, message: `rows needs an array of rows, such as a scan result; this is ${result.t === 'record' ? 'a record' : result.t === 'string' ? 'a string' : 'a number'}` });
        expr = { kind: 'num', value: 0, span: expr.span };
      }
    } else if (result.t === 'record' && options.record) { expr = toExpr(result); type = result.shape; }
    else if (options.display && result.t === 'string') { expr = result.expr; string = true; }
    else { expr = asNumber(result, problems); type = result.t === 'unknown' ? 'unknown' : 'number'; }
    if (!problems.length && countNodes([expr]) > MAX_RESOLVED_NODES)
      problems.push({ severity: 'error', span: expr.span, message: `the expression is too large once its record fields are resolved (more than ${MAX_RESOLVED_NODES} steps)` });
    if (problems.length) return fail(problems);
  }
  const diagnostics: Diagnostic[] = [];
  const refs = new Map<string, Span>();
  const locals = new Map<string, Span>();
  const calls: Call[] = [];
  collectRefs(expr, refs, diagnostics, { locals, calls });
  // A free reference to the scoped name is the bound value, not a document name.
  if (scope) {
    const span = refs.get(scope.name);
    if (span && scope.conflict) diagnostics.push({ severity: 'error', message: scope.conflict, span });
    refs.delete(scope.name);
  }
  else if (options.unbound && refs.has(options.unbound.name) && !program.names.has(options.unbound.name))
    diagnostics.push({ severity: 'error', message: options.unbound.message, span: refs.get(options.unbound.name)! });
  for (const [ref] of refs) if (!program.names.has(ref) && constant(ref) !== undefined) refs.delete(ref);
  for (const [ref, span] of refs) {
    if (!program.names.has(ref)) { if (ref !== options.unbound?.name) diagnostics.push({ severity: 'error', message: unknownName(ref, span, locals, program.names), span }); }
    else if (program.names.get(ref)!.kind === 'function') diagnostics.push({ severity: 'error', message: functionAsValue(ref), span });
  }
  checkCalls(calls, undefined, program.names, new Map(), program.functions ?? new Map(), diagnostics);
  const bound = bindCalls(expr, program.functions, program.names);
  if (!diagnostics.length) tooDeep(bound, calls, MAX_NESTING, diagnostics);
  const deps = freeNames(refs.keys(), calls, program.functions);
  // Array names have no session result of their own. Subscribe to the document names their
  // definition reads, including arrays reached through a called function, so input changes redraw rows.
  const seenArrays = new Set<string>();
  for (const name of deps) {
    const array = program.arrays?.get(name);
    if (!array || seenArrays.has(name)) continue;
    seenArrays.add(name);
    const arrayRefs = new Map<string, Span>();
    const arrayCalls: Call[] = [];
    collectRefs(array, arrayRefs, [], { calls: arrayCalls });
    for (const dep of freeNames(arrayRefs.keys(), arrayCalls, program.functions)) deps.add(dep);
  }
  if (diagnostics.length) return { type, deps, diagnostics };
  return { expr: bound, ...(string ? { string: true as const } : {}), type, deps, diagnostics };
}
