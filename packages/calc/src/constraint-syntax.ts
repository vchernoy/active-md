/** Reads the constraint of an input, such as `array[1..10] of { x: number, name: string, size: ["S", "M"] }`. Lengths and ranges have literal bounds. */
import { RESERVED } from './builtins.js';
import type { ExprParser } from './expression-parser.js';
import type { WrittenConstraint } from './input-constraints.js';
import type { Token } from './lexer.js';
import { ParseError } from './parse-error.js';
import { MAX_FIELDS, MAX_LEAVES } from './record-limits.js';
import { DEFAULT_LIMITS, MAX_ARRAY_INPUT_LENGTH, MAX_STRING_BYTES, type Range } from './types.js';

const is = (t: Token, value: string): boolean => (t.t === 'op' || t.t === 'name') && t.value === value;

/**
 * Look ahead without reserving 'array', 'of' or 'number'. Existing lower-bound
 * expressions such as array[0]..10, number..10 and { a = 1; a }..10 must still parse.
 */
export function startsConstraint(p: ExprParser, recordDefault = false): boolean {
  const start = p.pos;
  try {
    p.skipLines();
    const first = p.next();
    // A literal such as {x: 1}.x may be the lower bound of a numeric range.
    if (is(first, '{')) return recordDefault;
    if (!is(first, 'array')) return false;
    p.skipLines();
    if (is(p.peek(), '[')) {
      // A length needs at most two literal bounds, signs and '..'. Do not scan an index expression.
      p.next();
      for (let i = 0; i <= 5; i++) {
        const t = p.next();
        if (t.t === 'eof') return false;
        if (is(t, ']')) break;
      }
      p.skipLines();
    }
    if (!is(p.peek(), 'of')) return false;
    p.next();
    p.skipLines();
    // A domain named array can be followed by a definition named of.
    return !is(p.peek(), '=');
  } finally { p.pos = start; }
}

/**
 * Composite constraints use literal bounds. Legacy numeric ranges keep their expression parser.
 * A leaf can be a list of values, as after a top-level `in`: an array literal or an expression
 * that starts with a name in `declared`, a call or a keyword. Another name is a misspelt type or list.
 * `shapeOnly`: an input of a module, which has a type and nothing more.
 */
export const parseConstraint = (p: ExprParser, declared: ReadonlySet<string>, shapeOnly = false): WrittenConstraint => new ConstraintReader(p, declared, shapeOnly).read(1);

class ConstraintReader {
  private leaves = 0;
  constructor(private readonly p: ExprParser, private readonly declared: ReadonlySet<string>, private readonly shapeOnly: boolean) {}

  read(depth: number): WrittenConstraint {
    const { p } = this;
    p.skipLines();
    const { span } = p.peek();
    if (depth > Math.min(DEFAULT_LIMITS.maxDepth, p.maxDepth)) throw new ParseError('input constraint is nested too deeply', span);
    if (accept(p, 'array')) return this.readArray(depth);
    if (accept(p, '{')) return this.readRecord(depth);
    if (++this.leaves > MAX_LEAVES) throw new ParseError(`input constraint exceeds ${MAX_LEAVES} numeric fields`, span);
    return this.readLeaf();
  }

  /** After `array`. */
  private readArray(depth: number): WrittenConstraint {
    const { p } = this;
    p.skipLines();
    const size = this.readLength(ARRAY_LENGTH);
    p.skipLines();
    expect(p, 'of');
    return { kind: 'array', size, element: this.read(depth + 1) };
  }

  /** After `{`. */
  private readRecord(depth: number): WrittenConstraint {
    const { p } = this, fields = new Map<string, WrittenConstraint>();
    for (;;) {
      p.skipLines();
      if (fields.size && accept(p, '}')) break;
      const key = p.peek();
      if (key.t !== 'name') throw new ParseError('expected a field name in the record constraint', key.span);
      if (RESERVED.has(key.value)) throw new ParseError(`"${key.value}" is a reserved word`, key.span);
      if (fields.has(key.value)) throw new ParseError(`duplicate field "${key.value}" in record constraint`, key.span);
      if (fields.size >= MAX_FIELDS) throw new ParseError(`a record can have at most ${MAX_FIELDS} fields`, key.span);
      p.next();
      p.skipLines();
      expect(p, ':');
      fields.set(key.value, this.read(depth + 1));
      p.skipLines();
      if (accept(p, '}')) break;
      expect(p, ',');
    }
    return { kind: 'record', fields };
  }

  private readLeaf(): WrittenConstraint {
    const { p } = this, t = p.peek();
    if (accept(p, 'string')) return { kind: 'string', size: this.readLength(STRING_LENGTH) };
    if (accept(p, 'number')) return { kind: 'number' };
    if (this.startsList(t)) {
      this.refuseInModule();
      const expr = p.expr();
      if (is(p.peek(), '..')) throw new ParseError('a range inside a record or array constraint has literal bounds, such as 0..10', expr.span);
      return { kind: 'list', expr };
    }
    if (t.t !== 'num' && !is(t, '..') && !is(t, '-') && !is(t, '+'))
      throw new ParseError(this.shapeOnly ? 'expected number, string, a record or an array constraint'
        : 'expected number, string, a range, a list of values, a record or an array constraint' + (t.t === 'name' ? `; "${t.value}" is not a list defined above` : ''), t.span);
    this.refuseInModule();
    return { kind: 'number', range: readBounds(p, NUMBER) };
  }

  /** `[…]` after a type with a length, or any length when it isn't there. */
  private readLength(of: Ends): Range {
    if (!accept(this.p, '[')) return { min: of.min, max: of.max };
    this.refuseInModule();
    const size = readBounds(this.p, of);
    expect(this.p, ']');
    return size;
  }

  /** Whether a list of values (#578) starts at `t`, the next token. */
  private startsList(t: Token): boolean {
    if (is(t, '[') || is(t, '(')) return true;
    if (t.t !== 'name') return false;
    return this.declared.has(t.value) || RESERVED.has(t.value) || is(this.p.at(this.p.pos + 1), '(');
  }

  private refuseInModule(): void {
    if (this.shapeOnly) throw new ParseError('module inputs support shapes only, without sizes, ranges or lists of values', this.p.peek().span);
  }
}

function accept(p: ExprParser, value: string): boolean {
  if (!is(p.peek(), value)) return false;
  p.next();
  return true;
}
function expect(p: ExprParser, value: string): void {
  if (!accept(p, value)) throw new ParseError(`expected "${value}" in input constraint`, p.peek().span);
}

/** What a pair of bounds limits, and what it is between when a bound is left out. A length is a whole number inside these, also when it is written. */
type Ends = Range & { readonly length?: 'array' | 'string' };
const NUMBER: Ends = { min: -Infinity, max: Infinity };
const ARRAY_LENGTH: Ends = { min: 0, max: MAX_ARRAY_INPUT_LENGTH, length: 'array' };
const STRING_LENGTH: Ends = { min: 0, max: MAX_STRING_BYTES, length: 'string' };

/** `a..b`, `a..` or `..b`; for a length, also `a` alone. */
function readBounds(p: ExprParser, of: Ends): Range {
  const at = p.peek().span;
  const min = is(p.peek(), '..') ? of.min : readBound(p, of);
  if (of.length && is(p.peek(), ']')) return { min, max: min };
  p.skipLines();
  expect(p, '..');
  // Keep the newline following an open-ended element range for the statement parser.
  const afterDots = p.pos;
  p.skipLines();
  let { max } = of;
  if (p.peek().t === 'num' || is(p.peek(), '-') || is(p.peek(), '+')) max = readBound(p, of);
  else p.pos = afterDots;
  if (min > max) throw new ParseError(`the ${of.length ? 'length ' : ''}range ${min}..${max} is empty`, at);
  return { min, max };
}

/** A number with or without a sign. */
function readBound(p: ExprParser, { length, max }: Ends): number {
  const at = p.peek().span;
  const negative = accept(p, '-');
  if (!negative) accept(p, '+');
  const t = p.peek();
  if (t.t !== 'num') throw new ParseError('expected a numeric bound', t.span);
  p.next();
  const n = negative ? -t.value : t.value;
  if (length && (!Number.isInteger(n) || n < 0 || n > max)) throw new ParseError(`${length} length must be a whole number from 0 to ${max}`, at);
  return n === 0 ? 0 : n;
}
