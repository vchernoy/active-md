/**
 * Destructuring patterns (#357): reading `{ x, y: name, … }`, the names a malformed statement still
 * defines, and lowering a pattern into ordinary definitions. The parser supplies the tokens; this
 * module knows nothing else about statements, so later pattern forms (nested records, function
 * parameters, loop binders) can grow here without growing the parser.
 */
import { builtin, RESERVED } from './builtins.js';
import { MAX_FIELDS, UNREAD } from './records.js';
import type { Token } from './lexer.js';
import type { Expr, LocalDefinition, Span } from './types.js';

/**
 * One field of a record pattern: `field` read into `name` (the same unless renamed), or taken apart
 * by a nested pattern, as `pos` in `{ pos: { x, y } }` (#809).
 */
export type PatternField = { field: string; fieldSpan: Span } & ({ name: string; nameSpan: Span; pattern?: undefined } | { pattern: RecordPattern });
/** A record pattern `{ x, y: name, … }`, from its `{` to its `}`. */
export type RecordPattern = { open: Span; close: Span; fields: PatternField[] };

/** How deep record patterns nest (#809): `{ a: { b: { c } } }` is three levels. */
export const MAX_PATTERN_DEPTH = 8;

/**
 * `_` (#818) stands where the rules need a name and binds nothing: "a value is here, I don't use it".
 * Each one becomes its own hidden name, so it is never shown, never warned about and never collides.
 */
export const PLACEHOLDER = '_';
export const placeholder = (at: Span): string => `${UNREAD}skip:${at.block}:${at.start}`;
/** True for a placeholder's hidden name. */
export const isPlaceholder = (name: string): boolean => name.startsWith(`${UNREAD}skip:`);

/** True when the pattern binds at least one name, not only placeholders (#818). */
export function bindsName(p: RecordPattern): boolean {
  return p.fields.some(f => f.pattern ? bindsName(f.pattern) : !isPlaceholder(f.name));
}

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

/** The hint for `[x, y] = a`, `for [i, j] in …` and `fn f([p, q])` (#844): arrays are not taken apart. */
export const ARRAY_PATTERN_HINT = 'array patterns are not supported; bind the array to a name and read x = a[0]';

/** The index of the `]` that closes the `[` at `start`, counting brackets of every kind, or -1. */
export function arrayPatternClose(tokens: readonly Token[], start: number): number {
  if (!isOp(tokens[start], '[')) return -1;
  for (let k = start, depth = 0; k < tokens.length; k++) {
    const t = tokens[k]!;
    if (t.t === 'eof') return -1;
    if (isOp(t, '[') || isOp(t, '{') || isOp(t, '(')) depth++;
    else if ((isOp(t, ']') || isOp(t, '}') || isOp(t, ')')) && --depth === 0) return isOp(t, ']') ? k : -1;
  }
  return -1;
}

/**
 * `{ x, y: name, pos: { … }, … }`, with the reader at `{`. Newlines inside the braces are spaces
 * (#361). Each name is checked like any definition's. Every pattern names at least one field; the
 * whole pattern, nested ones included, names at most MAX_FIELDS and nests at most MAX_PATTERN_DEPTH.
 */
export function readRecordPattern(r: PatternReader, depth = 1, count = { fields: 0 }): RecordPattern {
  const open = r.next().span;
  if (depth > MAX_PATTERN_DEPTH) r.fail(`a pattern can nest at most ${MAX_PATTERN_DEPTH} levels`, open);
  const fields: PatternField[] = [];
  const skipLines = (): void => { while (r.peek().t === 'nl') r.next(); };
  for (;;) {
    skipLines();
    const field = r.next();
    if (isOp(field, '}') && !fields.length) r.fail('a pattern names at least one field: { x, y } = record', { ...open, end: field.span.end });
    if (field.t !== 'name') r.fail('expected a field name in the pattern', field.span);
    if (RESERVED.has(field.value)) r.fail(`"${field.value}" is a reserved word`, field.span);
    // `{ left, _ }` would ask for a field named "_": a placeholder needs the field's name (#818).
    if (field.value === PLACEHOLDER && !isOp(r.peek(), ':')) r.fail(`write the field's name before "_": { x, y: _ }`, field.span);
    if (++count.fields > MAX_FIELDS) r.fail(`a pattern can name at most ${MAX_FIELDS} fields`, field.span);
    // The name the field goes into, or none when a nested pattern takes it apart.
    let name: (Token & { t: 'name' }) | undefined = field;
    if (isOp(r.peek(), ':')) {
      r.next();
      skipLines();
      if (isOp(r.peek(), '{')) name = undefined;
      else {
        const renamed = r.next();
        if (renamed.t !== 'name') r.fail(`expected a name or a pattern { … } after "${field.value}:" in the pattern`, renamed.span);
        name = renamed;
      }
    }
    // `y: _` (#818): the record must have y, and its value is not bound.
    if (name?.value === PLACEHOLDER && name !== field) fields.push({ field: field.value, fieldSpan: field.span, name: placeholder(name.span), nameSpan: name.span });
    else if (name) {
      r.checkName(name.value, name.span);
      fields.push({ field: field.value, fieldSpan: field.span, name: name.value, nameSpan: name.span });
    } else fields.push({ field: field.value, fieldSpan: field.span, pattern: readRecordPattern(r, depth + 1, count) });
    skipLines();
    const sep = r.next();
    if (isOp(sep, ',')) continue;
    if (isOp(sep, '}')) return { open, close: sep.span, fields };
    r.fail(sep.t === 'sep' ? 'pattern fields are separated by ","' : 'expected "," or "}" after a pattern field', sep.span);
  }
}

/** True when the token at `k` is a whole element of an array pattern, `x` or `...x`, not part of an expression such as `p.x`, `f(x)` or `xs[x]`. */
function isElement(tokens: readonly Token[], k: number): boolean {
  // `...` is read as `..` and a stray dot.
  const before = tokens[k - 1]?.t === 'bad' && isOp(tokens[k - 2], '..') ? k - 3 : k - 1;
  const opens = ['[', '{', ',', ':'].some(op => isOp(tokens[before], op)) && !(isOp(tokens[before], '[') && tokens[before - 1]?.t === 'name');
  return opens && [',', ']', '}', '='].some(op => isOp(tokens[k + 1], op));
}

/**
 * The names a statement `{ … } = …` would define, read as far as its pattern is well-formed, for
 * recovery after an error: they still count as defined, so their uses don't add "unknown name".
 * `tokens` is the statement without newlines.
 */
export function patternNames(tokens: readonly Token[]): { value: string; span: Span }[] {
  // An unsupported array pattern `[x, y] = a` (#844) still defines its names, so their uses add no errors.
  const arrays = arrayPatternClose(tokens, 0);
  const close = arrays >= 0 ? arrays : patternClose(tokens, 0);
  if (close < 0 || !isOp(tokens[close + 1], '=')) return [];
  const names: { value: string; span: Span }[] = [];
  for (let k = 1, calls = 0; k < close; k++) {
    const t = tokens[k]!;
    if (isOp(t, '(')) calls++;
    else if (isOp(t, ')')) calls--;
    if (arrays >= 0 && (calls > 0 || !isElement(tokens, k))) continue;
    if (t.t !== 'name' || t.value === PLACEHOLDER || isOp(tokens[k + 1], ':') || RESERVED.has(t.value) || builtin(t.value)) continue;
    if (!names.some(n => n.value === t.value)) names.push({ value: t.value, span: t.span });
  }
  return names;
}

/**
 * The definitions a pattern makes from `source`: one per name, reading its field through `read`
 * (the parser's, which bounds the tree's height), each spanning `span`. A name in a nested pattern
 * reads a field chain, `x = s.pos.x`, so each name still evaluates only the fields on its path. With
 * `hidden`, a source that isn't a name is first defined once under that name, so a block evaluates
 * it once; without it, every name reads its fields of the same expression, which records' lazy
 * fields make cheap.
 */
export function patternDefinitions(pattern: RecordPattern, source: Expr, span: Span, read: (of: Expr, f: PatternField) => Expr, hidden?: string): LocalDefinition[] {
  const defs: LocalDefinition[] = [];
  let of = source;
  if (hidden !== undefined && source.kind !== 'ref') {
    defs.push({ name: hidden, nameSpan: source.span, expr: source, span: source.span });
    of = { kind: 'ref', name: hidden, span: source.span };
  }
  const walk = (p: RecordPattern, from: Expr): void => {
    for (const f of p.fields) {
      const field = read(from, f);
      if (f.pattern) walk(f.pattern, field);
      else defs.push({ name: f.name, nameSpan: f.nameSpan, expr: field, span });
    }
  };
  walk(pattern, of);
  return defs;
}
