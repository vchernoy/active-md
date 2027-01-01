/** Reads `fn name(params) body` (#275), whose parameters can be record patterns (#809). */
import type { ExprParser } from './expression-parser.js';
import { PLACEHOLDER, placeholder, UNREAD } from './internal-names.js';
import { checkName, join, ParseError, unexpectedToken } from './parse-error.js';
import { patternDefinitions, type RecordPattern } from './patterns.js';
import type { StatementOf } from './statement.js';
import { isOp } from './token-cursor.js';
import type { Expr, LocalDefinition, Span } from './types.js';

type Parameters = {
  params: string[];
  paramSpans: Span[];
  /** A record pattern in place of a parameter (#809) is a hidden parameter that its names read. */
  patterns: { param: string; pattern: RecordPattern; span: Span }[];
  /** Every name the parameters define, plain or in a pattern. */
  names: ReadonlySet<string>;
};

/** `fn` has been read, at `start`. The body is one expression (#356), on the line of `)` or the next (#361). */
export function parseFunction(p: ExprParser, start: Span): StatementOf<'function'> {
  const name = p.next();
  if (name.t !== 'name') throw new ParseError('expected the function\'s name after "fn"', name.span);
  checkName(name.value, name.span);
  p.continueLine();
  const open = p.peek();
  if (!isOp(open, '(')) throw new ParseError(`expected "(" after "fn ${name.value}"`, open.span);
  p.next();
  const { params, paramSpans, patterns, names } = readParameters(p, name.value);
  const body = readBody(p, name.value, p.expectOp(')').span);
  const span = join(start, p.prev().span);
  if (!patterns.length) return { kind: 'function', name: name.value, nameSpan: name.span, params, paramSpans, body, span };
  // Each pattern's names are the body's first locals, reading the hidden parameter (#809). A body
  // local can't reuse one, as it can't reuse a plain parameter.
  for (const d of body.defs) if (names.has(d.name)) throw new ParseError(`"${d.name}" is already a parameter of ${name.value}`, d.nameSpan);
  const defs = patterns.flatMap(({ param, pattern, span }): LocalDefinition[] => patternDefinitions(pattern, { kind: 'ref', name: param, span }, span, (of, f) => p.fieldOf(of, f)));
  return { kind: 'function', name: name.value, nameSpan: name.span, params, paramSpans, body: { ...body, defs: [...defs, ...body.defs] }, span, patternNames: defs.map(d => d.nameSpan) };
}

/** The parameters up to the `)`. Each name is defined once, in written order. */
function readParameters(p: ExprParser, fn: string): Parameters {
  const params: string[] = [];
  const paramSpans: Span[] = [];
  const patterns: Parameters['patterns'] = [];
  const names = new Set<string>();
  const take = (value: string, span: Span): void => {
    if (names.has(value)) throw new ParseError(`"${value}" is already a parameter of ${fn}`, span);
    names.add(value);
  };
  const add = (param: string, span: Span): void => { params.push(param); paramSpans.push(span); };
  if (isOp(p.peek(), ')')) return { params, paramSpans, patterns, names };
  for (;;) {
    if (isOp(p.peek(), '{')) {
      const pattern = p.recordPattern();
      for (const d of patternDefinitions(pattern, { kind: 'num', value: 0, span: pattern.open }, pattern.open, of => of)) take(d.name, d.nameSpan);
      const span = join(pattern.open, pattern.close);
      const param = `${UNREAD}param${params.length}`;
      patterns.push({ param, pattern, span });
      add(param, span);
    } else {
      p.rejectArrayPattern();
      const t = p.next();
      if (t.t !== 'name') throw new ParseError(`expected a parameter name or a pattern { … } in "fn ${fn}(…)"`, t.span);
      // `_` (#818): an argument the body doesn't read; it may repeat.
      if (t.value === PLACEHOLDER) add(placeholder(t.span), t.span);
      else {
        checkName(t.value, t.span);
        take(t.value, t.span);
        add(t.value, t.span);
      }
    }
    if (!isOp(p.peek(), ',')) return { params, paramSpans, patterns, names };
    p.next();
  }
}

/** Any expression, as on the right side of `=` (#356), on the line of the `)` at `close` or the next (#361). */
function readBody(p: ExprParser, fn: string, close: Span): Extract<Expr, { kind: 'block' }> {
  p.continueLine();
  const first = p.peek();
  if (p.atStatementEnd()) throw new ParseError(`fn ${fn}(…) needs a body: an expression or a block { … }`, close);
  if (isOp(first, '=')) throw new ParseError(`write the body of ${fn} without "=": fn ${fn}(…) expression`, first.span);
  const expr = p.expr();
  if (!p.atStatementEnd()) throw unexpectedToken(p.peek(), `after the body of ${fn}`);
  return expr.kind === 'block' ? expr : p.withLocals([], expr);
}
