/** Reads an input statement: `input x = 5`, with a range, a domain or a constraint after `in`. */
import { parseConstraint, startsConstraint } from './constraint-syntax.js';
import type { ExprParser } from './expression-parser.js';
import type { WrittenConstraint } from './input-constraints.js';
import { COMPARISONS } from './operators.js';
import { checkName, join, ParseError } from './parse-error.js';
import type { StatementOf } from './statement.js';
import { isOp, isWord } from './token-cursor.js';
import type { Expr, Span } from './types.js';

/** What an input's value must be: between two ends, in a list (#566), or as a constraint describes it. */
type Bounds = { range?: { min: Expr; max: Expr }; domain?: Expr; constraint?: WrittenConstraint };

/** `input` has been read. `declared`: the names above it. `inModule`: an input of a module (#611), where a type such as `number` is a constraint. */
export function parseInput(p: ExprParser, start: Span, declared: ReadonlySet<string>, inModule: boolean): StatementOf<'input'> {
  const name = p.next();
  if (name.t !== 'name') throw new ParseError('expected the input\'s name', name.span);
  checkName(name.value, name.span);
  p.continueLine();
  p.expectOp('=');
  const def = p.beforeIn();
  p.continueIf(t => isWord(t, 'in'));
  const bounds = isWord(p.peek(), 'in') ? parseBounds(p, def, declared, inModule) : {};
  if (!p.atStatementEnd()) {
    const word = (p.peek() as { value?: string }).value ?? '';
    throw new ParseError(`unexpected "${word}" after the input definition${bounds.domain && word === 'to' ? '; write a range with two dots, such as in 0..5' : ''}`, p.peek().span);
  }
  return { kind: 'input', name: name.value, nameSpan: name.span, default: def, span: join(start, p.prev().span), ...bounds };
}

/** From `in`. */
function parseBounds(p: ExprParser, def: Expr, declared: ReadonlySet<string>, inModule: boolean): Bounds {
  p.next();
  p.continueLine();
  const token = p.peek();
  // Preserve domains and range expressions referencing a prior binding named string.
  const scalarShape = token.t === 'name' && (token.value === 'string' || (inModule && token.value === 'number')) && !declared.has(token.value);
  if (scalarShape || startsConstraint(p, def.kind === 'record')) return { constraint: parseConstraint(p, declared, inModule) };
  const min = p.expr();
  p.continueIf(t => isOp(t, '..'));
  // `in a..b` is a range; `in [10, 15, 20]` or `in name` without `..` is a finite domain (#566).
  if (!isOp(p.peek(), '..')) return { domain: min };
  p.next();
  const max = p.expr();
  checkBound(p, min, 'minimum');
  checkBound(p, max, 'maximum');
  return { range: { min, max } };
}

/**
 * A range bound is a number. A comparison, membership or logical operator there makes it 0 or 1,
 * which is never what was meant: `input x = 0 in 0..10` followed by a line `  == 10` used to
 * continue the maximum and silently give the range 0..1 (#425).
 */
function checkBound(p: ExprParser, bound: Expr, which: 'minimum' | 'maximum'): void {
  const op = bound.kind === 'not' ? (bound.arg.kind === 'bin' && bound.arg.op === 'in' ? 'not in' : 'not')
    : bound.kind === 'bin' && (COMPARISONS.has(bound.op) || bound.op === 'and' || bound.op === 'or') ? bound.op : undefined;
  if (op) throw new ParseError(`the range's ${which} can't use "${op}": it would be 0 or 1; write the bound as a number, such as 0..10`, bound.span, p.peek());
}
