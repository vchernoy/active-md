/** Reads what starts with `{`: a block of local definitions and its result (#217), or a record (#298). */
import { RESERVED } from './builtins.js';
import type { ExprParser } from './expression-parser.js';
import { shownName, UNREAD } from './internal-names.js';
import type { Token } from './lexer.js';
import { checkName, join, ParseError, unexpectedToken } from './parse-error.js';
import { patternDefinitions } from './patterns.js';
import { MAX_FIELDS } from './record-limits.js';
import { isOp } from './token-cursor.js';
import type { Expr, LocalDefinition, RecordField, Span } from './types.js';

/** `{ defs; result }` (#217). `{` has been read. */
export function parseBlock(p: ExprParser, open: Token, depth: number): Expr {
  const first = p.peek();
  if (isOp(first, '}')) throw new ParseError('an empty record has no fields', join(open.span, p.next().span));
  // A record may start on the next line: `{` newline `name:` (#298).
  const k = p.past();
  if (p.at(k).t === 'name' && isOp(p.at(p.past(k + 1)), ':')) return parseRecord(p, open, depth);
  const defs: LocalDefinition[] = [];
  let result: Expr | undefined;
  for (;;) {
    const t = p.peek();
    if (t.t === 'nl' || t.t === 'sep') { p.next(); continue; }
    if (t.t === 'eof') throw new ParseError(`missing "}" for the block${p.opened(open.span)}`, t.span);
    if (isOp(t, '}')) {
      const close = p.next();
      if (!result) {
        const last = defs[defs.length - 1];
        if (last) throw new ParseError(`a block must end with an expression; "${shownName(last.name)} = …" is a definition`, last.span);
        throw new ParseError('a block must end with an expression', join(open.span, close.span));
      }
      return p.node({ kind: 'block', defs, result, span: join(open.span, close.span) }, ...defs.map(d => d.expr), result);
    }
    if (result) throw new ParseError('a block\'s result must be its last statement', t.span);
    if (t.t === 'name' && t.value === 'input') throw new ParseError('inputs are defined only at the top level of a calc block, not inside { }', t.span);
    if (t.t === 'name' && t.value === 'fn') throw new ParseError('functions are defined only at the top level of a calc block, not inside { }', t.span);
    if (p.atArrayPattern()) p.rejectArrayPattern();
    if (p.atPattern()) {
      // `{ x, y } = e` (#357): one local per name. A source that isn't a name is a hidden local, evaluated once.
      const { pattern, expr } = p.destructure(depth);
      endOfStatement(p);
      defs.push(...patternDefinitions(pattern, expr, join(pattern.open, expr.span), (of, f) => p.fieldOf(of, f), `${UNREAD}pattern${defs.length}`));
      continue;
    }
    if (t.t === 'name' && isOp(p.at(p.past(p.pos + 1)), '=')) {
      p.next(); p.continueLine(); p.next();
      checkName(t.value, t.span);
      const expr = p.expr(0, depth + 1);
      endOfStatement(p);
      defs.push({ name: t.value, nameSpan: t.span, expr, span: join(t.span, expr.span) });
      continue;
    }
    result = p.expr(0, depth + 1);
    endOfStatement(p);
  }
}

/** `{ field: expr, … }` (#298). `{` has been read and the next tokens are `name :`. */
function parseRecord(p: ExprParser, open: Token, depth: number): Expr {
  const fields: RecordField[] = [];
  const seen = new Map<string, Span>();
  for (;;) {
    // Newlines directly inside a record are spaces: no statement can end there (#361).
    p.skipLines();
    const name = p.next();
    if (isOp(name, '}') && fields.length) return p.node({ kind: 'record', fields, span: join(open.span, name.span) }, ...fields.map(f => f.expr));
    if (name.t === 'eof') throw new ParseError(`missing "}" for the record${p.opened(open.span)}`, name.span);
    if (name.t !== 'name') throw new ParseError('expected a field name in the record', name.span);
    if (RESERVED.has(name.value)) throw new ParseError(`"${name.value}" is a reserved word`, name.span);
    const prior = seen.get(name.value);
    if (prior) {
      const line = p.lineOf(prior);
      throw new ParseError(`the field "${name.value}" is already in this record${line === undefined ? '' : ` (line ${line})`}`, name.span);
    }
    if (fields.length === MAX_FIELDS) throw new ParseError(`a record can have at most ${MAX_FIELDS} fields`, name.span);
    seen.set(name.value, name.span);
    p.skipLines();
    p.expectOp(':');
    const expr = p.expr(0, depth + 1);
    fields.push({ name: name.value, nameSpan: name.span, expr });
    p.skipLines();
    const sep = p.next();
    if (isOp(sep, ',')) continue;
    if (isOp(sep, '}')) return p.node({ kind: 'record', fields, span: join(open.span, sep.span) }, ...fields.map(f => f.expr));
    if (sep.t === 'eof') throw new ParseError(`missing "}" for the record${p.opened(open.span)}`, sep.span);
    throw new ParseError(sep.t === 'sep' ? 'record fields are separated by ","' : 'expected "," or "}" after a record field', sep.span);
  }
}

/** Inside a block a statement ends at a newline, `;` or the closing brace. */
function endOfStatement(p: ExprParser): void {
  const t = p.peek();
  if (t.t === 'nl' || t.t === 'sep' || isOp(t, '}') || t.t === 'eof') return;
  throw unexpectedToken(t, `in the block`);
}
