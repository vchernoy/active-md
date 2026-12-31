/**
 * Destructuring patterns (#357): reading `{ x, y: name, … }`, the names a malformed statement still
 * defines, and lowering a pattern into ordinary definitions. The parser supplies the tokens; this
 * module knows nothing else about statements, so later pattern forms (nested records, function
 * parameters, loop binders) can grow here without growing parser.ts.
 */
import { builtin, RESERVED } from './builtins.js';
import { MAX_FIELDS } from './records.js';
import type { Token } from './lexer.js';
import type { Expr, LocalDefinition, Span } from './types.js';

/** One field of a record pattern: `field` read into `name` (the same unless renamed). */
export type PatternField = { field: string; fieldSpan: Span; name: string; nameSpan: Span };
/** A record pattern `{ x, y: name, … }`, from its `{` to its `}`. */
export type RecordPattern = { open: Span; close: Span; fields: PatternField[] };

/** What reading a pattern needs from the parser: its tokens, and its errors and name rules. */
export type PatternReader = {
  peek(): Token;
  next(): Token;
  /** Throw the parser's positioned error. */
  fail(message: string, span: Span): never;
  /** Reject a name that can't be defined: a reserved word or a built-in. */
  checkName(name: string, span: Span): void;
};

const isOp = (t: Token | undefined, value: string): boolean => t?.t === 'op' && t.value === value;

/**
 * The index of the `}` that closes the `{` at `start`, counting `{ }` and `( )` together, or -1 when
 * there is no `{` at `start` or it isn't closed.
 */
export function patternClose(tokens: readonly Token[], start: number): number {
  if (!isOp(tokens[start], '{')) return -1;
  for (let k = start, depth = 0; k < tokens.length; k++) {
    const t = tokens[k]!;
    if (t.t === 'eof') return -1;
    if (isOp(t, '{') || isOp(t, '(')) depth++;
    else if ((isOp(t, '}') || isOp(t, ')')) && --depth === 0) return k;
  }
  return -1;
}

/**
 * `{ x, y: name, … }`, with the reader at `{`. Newlines inside the braces are spaces (#361). Each
 * name is checked like any definition's; a pattern names 1 to MAX_FIELDS fields.
 */
export function readRecordPattern(r: PatternReader): RecordPattern {
  const open = r.next().span;
  const fields: PatternField[] = [];
  const skipLines = (): void => { while (r.peek().t === 'nl') r.next(); };
  for (;;) {
    skipLines();
    const field = r.next();
    if (isOp(field, '}') && !fields.length) r.fail('a pattern names at least one field: { x, y } = record', { ...open, end: field.span.end });
    if (field.t !== 'name') r.fail('expected a field name in the pattern', field.span);
    if (RESERVED.has(field.value)) r.fail(`"${field.value}" is a reserved word`, field.span);
    let name: Token & { t: 'name' } = field;
    if (isOp(r.peek(), ':')) {
      r.next();
      skipLines();
      const renamed = r.next();
      if (renamed.t !== 'name') r.fail(`expected a name after "${field.value}:" in the pattern`, renamed.span);
      name = renamed;
    }
    r.checkName(name.value, name.span);
    if (fields.length === MAX_FIELDS) r.fail(`a pattern can name at most ${MAX_FIELDS} fields`, field.span);
    fields.push({ field: field.value, fieldSpan: field.span, name: name.value, nameSpan: name.span });
    skipLines();
    const sep = r.next();
    if (isOp(sep, ',')) continue;
    if (isOp(sep, '}')) return { open, close: sep.span, fields };
    r.fail(sep.t === 'sep' ? 'pattern fields are separated by ","' : 'expected "," or "}" after a pattern field', sep.span);
  }
}

/**
 * The names a statement `{ … } = …` would define, read as far as its pattern is well-formed, for
 * recovery after an error: they still count as defined, so their uses don't add "unknown name".
 * `tokens` is the statement without newlines.
 */
export function patternNames(tokens: readonly Token[]): { value: string; span: Span }[] {
  const close = patternClose(tokens, 0);
  if (close < 0 || !isOp(tokens[close + 1], '=')) return [];
  const names: { value: string; span: Span }[] = [];
  for (let k = 1; k < close; k++) {
    const t = tokens[k]!;
    if (t.t !== 'name' || isOp(tokens[k + 1], ':') || RESERVED.has(t.value) || builtin(t.value)) continue;
    if (!names.some(n => n.value === t.value)) names.push({ value: t.value, span: t.span });
  }
  return names;
}

/**
 * The definitions a pattern makes from `source`: one per name, reading its field through `read`
 * (the parser's, which bounds the tree's height), each spanning `span`. With `hidden`, a source
 * that isn't a name is first defined once under that name, so a block evaluates it once; without
 * it, every name reads its field of the same expression, which records' lazy fields make cheap.
 */
export function patternDefinitions(pattern: RecordPattern, source: Expr, span: Span, read: (of: Expr, f: PatternField) => Expr, hidden?: string): LocalDefinition[] {
  const defs: LocalDefinition[] = [];
  let of = source;
  if (hidden !== undefined && source.kind !== 'ref') {
    defs.push({ name: hidden, nameSpan: source.span, expr: source, span: source.span });
    of = { kind: 'ref', name: hidden, span: source.span };
  }
  for (const f of pattern.fields) defs.push({ name: f.name, nameSpan: f.nameSpan, expr: read(of, f), span });
  return defs;
}
