/** Reads one statement: a value, a destructuring and `assert` here, `input` and `fn` in their own modules. */
import type { ExprParser } from './expression-parser.js';
import { parseFunction } from './function-syntax.js';
import { parseInput } from './input-syntax.js';
import { isPlaceholder } from './internal-names.js';
import type { Token } from './lexer.js';
import { checkName, join, ParseError, unexpectedToken } from './parse-error.js';
import { patternDefinitions } from './patterns.js';
import type { Statement, StatementOf } from './statement.js';
import { isOp, isWord } from './token-cursor.js';
import { MAX_ASSERT_MESSAGE, type Span } from './types.js';

/** `declared`: the names above the statement. `inModule`: the statement is in a module (#611). */
export function parseStatement(p: ExprParser, declared: ReadonlySet<string>, inModule = false): Statement | Statement[] {
  if (p.atPattern()) return parseDestructuring(p);
  if (p.atArrayPattern()) p.rejectArrayPattern();
  const first = p.next();
  if (isWord(first, 'input')) return parseInput(p, first.span, declared, inModule);
  // `assert` and `fn` are keywords only at the start of a statement and not before `=`, so both stay names.
  if (isWord(first, 'assert') && !isOp(p.peek(), '=')) return parseAssertion(p, first.span);
  if (isWord(first, 'fn') && !isOp(p.peek(), '=')) return parseFunction(p, first.span);
  return parseValue(p, first);
}

/** `name = expr`; the name, or what stands in its place, has been read. */
function parseValue(p: ExprParser, first: Token): StatementOf<'value'> {
  if (first.t !== 'name') throw new ParseError('a line must start with a name, "input" or "fn"', first.span);
  checkName(first.value, first.span);
  p.continueLine();
  const eq = p.peek();
  if (isOp(eq, '(')) throw new ParseError(`to define a function, write "fn ${first.value}(…) { … }"`, eq.span);
  p.expectOp('=');
  const expr = p.expr();
  if (!p.atStatementEnd()) throw unexpectedToken(p.peek(), 'after the expression');
  return { kind: 'value', name: first.value, nameSpan: first.span, expr, span: join(first.span, expr.span) };
}

/** `assert expr` (#553), from `assert` at `start`, which has been read. */
function parseAssertion(p: ExprParser, start: Span): StatementOf<'assert'> {
  if (p.atStatementEnd()) throw new ParseError('assert needs a condition, such as assert len(xs) == 3', start);
  const expr = p.expr();
  // A comma inside a call, an array or a record belongs to the expression, so one here starts the message.
  const message = isOp(p.peek(), ',') ? assertMessage(p) : undefined;
  if (!p.atStatementEnd()) throw unexpectedToken(p.peek(), message === undefined ? 'after the assertion' : "after the assertion's message");
  // The statement ends at its last token, a closing parenthesis or the message included.
  return { kind: 'assert', name: `\0assert:${start.block}:${start.start}`, nameSpan: start, expr, ...(message === undefined ? {} : { message }), span: join(start, p.prev().span) };
}

/**
 * The message of `assert expr, "message"` (#595), at its comma: one nonempty string literal of at most
 * MAX_ASSERT_MESSAGE characters, on this line or the next. It is plain text, never evaluated.
 */
function assertMessage(p: ExprParser): string {
  const comma = p.next();
  // Go to the next line only for a string, so a forgotten message doesn't take in the statement below.
  const at = p.pos;
  p.skipLines();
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
function parseDestructuring(p: ExprParser): StatementOf<'value'>[] {
  const { pattern, expr } = p.destructure(0);
  if (!p.atStatementEnd()) throw unexpectedToken(p.peek(), 'after the expression');
  const defs = patternDefinitions(pattern, expr, join(pattern.open, expr.span), (of, f) => p.fieldOf(of, f));
  // A placeholder field (#818) is a check, not a name: at the top level there is no shared block, so a
  // name carries the checks written before it, and the last name those after it, as unused hidden
  // locals, type-checked but never evaluated. Missing fields are then reported in source order (#844).
  const last = defs.filter(d => !isPlaceholder(d.name)).at(-1);
  const out: StatementOf<'value'>[] = [];
  let checks: typeof defs = [];
  defs.forEach((d, i) => {
    if (isPlaceholder(d.name)) { checks.push(d); return; }
    if (d === last) checks = [...checks, ...defs.slice(i + 1)];
    out.push({ kind: 'value', ...d, ...(checks.length ? { expr: p.withLocals(checks, d.expr), checked: true as const } : {}) });
    checks = [];
  });
  return out;
}
