import { RESERVED } from './builtins.js';
import type { Token } from './lexer.js';
import { isArrayType, MAX_FIELDS, MAX_LEAVES } from './records.js';
import { DEFAULT_LIMITS, MAX_ARRAY_INPUT_LENGTH, MAX_STRING_BYTES, type Expr, type FieldType, type InputRecord, type InputValue, type Range, type Span } from './types.js';

/**
 * The constraint supplies a complete element type even when the initial array is empty.
 * `values` (#578): the only values the leaf takes, in written order. A number's `range` is then their
 * smallest and largest value, as for a domain of the whole input (#566).
 */
export type InputConstraint =
  | { kind: 'string'; size: Range; values?: ReadonlySet<string> }
  | { kind: 'number'; range?: Range; values?: ReadonlySet<number> }
  | { kind: 'array'; size: Range; element: InputConstraint }
  | { kind: 'record'; fields: ReadonlyMap<string, InputConstraint> };

/** A leaf written as a list of values (#578), before its values are known. `of`: their type, once it is resolved. */
export type ListConstraint = { kind: 'list'; expr: Expr; of?: 'string' | 'number' };
/** A constraint as parsed. */
export type WrittenConstraint = Extract<InputConstraint, { kind: 'string' | 'number' }> | ListConstraint
  | { kind: 'array'; size: Range; element: WrittenConstraint }
  | { kind: 'record'; fields: ReadonlyMap<string, WrittenConstraint> };

type Cursor = { pos: number; readonly maxDepth: number; peek(): Token; next(): Token; expr(): Expr };
const is = (t: Token, value: string) => (t.t === 'op' || t.t === 'name') && t.value === value;
const skipLines = (p: Cursor) => { while (p.peek().t === 'nl') p.next(); };

/**
 * Look ahead without reserving 'array', 'of' or 'number'. Existing lower-bound
 * expressions such as array[0]..10, number..10 and { a = 1; a }..10 must still parse.
 */
export function startsConstraint(p: Cursor, recordDefault = false): boolean {
  const start = p.pos;
  try {
    skipLines(p);
    const first = p.next();
    // A literal such as {x: 1}.x may be the lower bound of a numeric range.
    if (is(first, '{')) return recordDefault;
    if (!is(first, 'array')) return false;
    skipLines(p);
    if (is(p.peek(), '[')) {
      // A length needs at most two literal bounds, signs and '..'. Do not scan an index expression.
      p.next();
      for (let i = 0; i <= 5; i++) {
        const t = p.next();
        if (t.t === 'eof') return false;
        if (is(t, ']')) break;
      }
      skipLines(p);
    }
    if (!is(p.peek(), 'of')) return false;
    p.next();
    skipLines(p);
    // A domain named array can be followed by a definition named of.
    return !is(p.peek(), '=');
  } finally { p.pos = start; }
}

/**
 * Composite constraints use literal bounds. Legacy numeric ranges keep their expression parser.
 * A leaf can be a list of values, as after a top-level `in`: an array literal or an expression
 * that starts with a name in `declared`, a call or a keyword. Another name is a misspelt type or list.
 */
export function parseConstraint(p: Cursor, ParseError: new (message: string, span: Span) => Error, declared: ReadonlySet<string>, shapeOnly = false): WrittenConstraint {
  const accept = (v: string) => {
    if (!is(p.peek(), v)) return false;
    p.next();
    return true;
  };
  const expect = (v: string) => {
    if (!accept(v)) throw new ParseError(`expected "${v}" in input constraint`, p.peek().span);
  };
  const endpoint = (size: boolean, limit: number) => {
    const at = p.peek().span;
    const negative = accept('-');
    if (!negative) accept('+');
    const t = p.peek();
    if (t.t !== 'num') throw new ParseError('expected a numeric bound', t.span);
    p.next();
    const n = negative ? -t.value : t.value;
    if (size && (!Number.isInteger(n) || n < 0 || n > limit))
      throw new ParseError(`${limit === MAX_STRING_BYTES ? 'string' : 'array'} length must be a whole number from 0 to ${limit}`, at);
    return n === 0 ? 0 : n;
  };
  const bounds = (size: boolean, limit = MAX_ARRAY_INPUT_LENGTH): Range => {
    if (shapeOnly) throw new ParseError('module inputs support shapes only, without sizes, ranges or lists of values', p.peek().span);
    const at = p.peek().span;
    const min = is(p.peek(), '..') ? (size ? 0 : -Infinity) : endpoint(size, limit);
    if (size && is(p.peek(), ']')) return { min, max: min };
    skipLines(p);
    expect('..');
    // Keep the newline following an open-ended element range for the statement parser.
    const afterDots = p.pos;
    skipLines(p);
    let max = size ? limit : Infinity;
    if (p.peek().t === 'num' || is(p.peek(), '-') || is(p.peek(), '+')) max = endpoint(size, limit);
    else p.pos = afterDots;
    if (min > max) throw new ParseError(`the ${size ? 'length ' : ''}range ${min}..${max} is empty`, at);
    return { min, max };
  };
  let leaves = 0;
  const startsList = (t: Token): boolean => {
    if (is(t, '[') || is(t, '(')) return true;
    if (t.t !== 'name') return false;
    if (declared.has(t.value) || RESERVED.has(t.value)) return true;
    const start = p.pos;
    p.next();
    const call = is(p.peek(), '(');
    p.pos = start;
    return call;
  };
  const read = (depth: number): WrittenConstraint => {
    skipLines(p);
    const t = p.peek();
    if (depth > Math.min(DEFAULT_LIMITS.maxDepth, p.maxDepth)) throw new ParseError('input constraint is nested too deeply', t.span);
    if (accept('array')) {
      skipLines(p);
      let size = { min: 0, max: MAX_ARRAY_INPUT_LENGTH };
      if (accept('[')) {
        size = bounds(true);
        expect(']');
        skipLines(p);
      }
      expect('of');
      return { kind: 'array', size, element: read(depth + 1) };
    }
    if (accept('{')) {
      const fields = new Map<string, WrittenConstraint>();
      for (;;) {
        skipLines(p);
        if (fields.size && accept('}')) break;
        const key = p.peek();
        if (key.t !== 'name') throw new ParseError('expected a field name in the record constraint', key.span);
        if (RESERVED.has(key.value)) throw new ParseError(`"${key.value}" is a reserved word`, key.span);
        if (fields.has(key.value)) throw new ParseError(`duplicate field "${key.value}" in record constraint`, key.span);
        if (fields.size >= MAX_FIELDS) throw new ParseError(`a record can have at most ${MAX_FIELDS} fields`, key.span);
        p.next();
        skipLines(p);
        expect(':');
        fields.set(key.value, read(depth + 1));
        skipLines(p);
        if (accept('}')) break;
        expect(',');
      }
      return { kind: 'record', fields };
    }
    if (++leaves > MAX_LEAVES) throw new ParseError(`input constraint exceeds ${MAX_LEAVES} numeric fields`, t.span);
    if (accept('string')) {
      if (!accept('[')) return { kind: 'string', size: { min: 0, max: MAX_STRING_BYTES } };
      const size = bounds(true, MAX_STRING_BYTES);
      expect(']');
      return { kind: 'string', size };
    }
    if (accept('number')) return { kind: 'number' };
    if (startsList(t)) {
      if (shapeOnly) throw new ParseError('module inputs support shapes only, without sizes, ranges or lists of values', t.span);
      const expr = p.expr();
      if (is(p.peek(), '..')) throw new ParseError('a range inside a record or array constraint has literal bounds, such as 0..10', expr.span);
      return { kind: 'list', expr };
    }
    if (t.t !== 'num' && !is(t, '..') && !is(t, '-') && !is(t, '+'))
      throw new ParseError(shapeOnly ? 'expected number, string, a record or an array constraint'
        : 'expected number, string, a range, a list of values, a record or an array constraint' + (t.t === 'name' ? `; "${t.value}" is not a list defined above` : ''), t.span);
    return { kind: 'number', range: bounds(false) };
  };
  return read(1);
}

/** Replace each list of a constraint, in written order. `path` names its leaf from `name`, with `[]` for an element. */
export function replaceLists(name: string, c: WrittenConstraint, replace: (list: ListConstraint, path: string) => InputConstraint): InputConstraint;
export function replaceLists(name: string, c: WrittenConstraint, replace: (list: ListConstraint, path: string) => WrittenConstraint): WrittenConstraint;
export function replaceLists(name: string, c: WrittenConstraint, replace: (list: ListConstraint, path: string) => WrittenConstraint): WrittenConstraint {
  if (c.kind === 'list') return replace(c, name);
  if (c.kind === 'array') return { ...c, element: replaceLists(`${name}[]`, c.element, replace) };
  if (c.kind === 'record') return { ...c, fields: new Map([...c.fields].map(([field, child]) => [field, replaceLists(`${name}.${field}`, child, replace)])) };
  return c;
}

/** The type of the values. A list is part of the input, not of the type: its leaf is a plain string or number. */
export function constraintType(c: WrittenConstraint): FieldType {
  if (c.kind === 'list') return c.of ?? 'number';
  if (c.kind === 'number' || c.kind === 'string') return c.kind;
  if (c.kind === 'record') return new Map([...c.fields].map(([field, child]) => [field, constraintType(child)]));
  const item = constraintType(c.element);
  return item === 'string' ? 'strings' : item === 'number' ? 'array' : isArrayType(item) ? { of: item } : { rows: item };
}

/**
 * A finite domain (#566) as text for messages: `[10, 15, 20]`, or its first ten values and how many
 * more, so a message stays short.
 */
export function formatDomain(domain: readonly number[]): string {
  return domain.length <= 10 ? `[${domain.join(', ')}]` : `[${domain.slice(0, 10).join(', ')}, … ${domain.length - 10} more]`;
}

/** Apply refinements to a shape-checked, privately owned value. Report the offending path for default diagnostics. */
export function checkConstraint(name: string, value: InputValue, c: InputConstraint, onError?: (path: string) => void): string | undefined {
  const fail = (why: string) => { onError?.(name); return `"${name}" ${why}`; };
  if (c.kind === 'string') {
    if (typeof value !== 'string') return fail('takes a string');
    if (c.values) return c.values.has(value) ? undefined : fail('is outside its string domain');
    const n = [...value].length;
    if (n < c.size.min || n > c.size.max) return fail(`has string length ${n}, expected ${c.size.min}..${c.size.max}`);
  } else if (c.kind === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return fail('takes a finite number');
    // The range is only the hull of a list. -0 is 0, as in a Set.
    if (c.values) return c.values.has(value) ? undefined : fail(`takes one of ${formatDomain([...c.values])}`);
    if (c.range && (value < c.range.min || value > c.range.max)) {
      const { min, max } = c.range;
      return fail(`is outside ${min === -Infinity ? '' : min}..${max === Infinity ? '' : max}`);
    }
  } else if (c.kind === 'array') {
    if (!Array.isArray(value)) return fail('takes an array');
    const { min, max } = c.size;
    if (value.length < min || value.length > max)
      return fail(`has length ${value.length}, expected ${min === max ? min : min + '..' + max}`);
    for (let i = 0; i < value.length; i++) {
      const problem = checkConstraint(`${name}[${i}]`, value[i], c.element, onError);
      if (problem) return problem;
    }
  } else {
    if (typeof value !== 'object' || Array.isArray(value)) return fail('takes a record');
    for (const [field, child] of c.fields) {
      const problem = checkConstraint(`${name}.${field}`, (value as InputRecord)[field]!, child, onError);
      if (problem) return problem;
    }
  }
  return undefined;
}
