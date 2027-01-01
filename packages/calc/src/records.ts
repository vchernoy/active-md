import { moduleArguments } from './module-arguments.js';
import { arrayFunction, builtin, constant, MAX_ARRAY_LENGTH, takes } from './builtins.js';
import { formatProblem, joinProblem, PLUS_STRING } from './text.js';
import { checkCall, recordFromFields, type Signatures } from './infer.js';
import type { ArrayCell, ArraysOf, ArrayType, Diagnostic, Expr, FieldType, LocalDefinition, RowsOf, Shape, Span } from './types.js';

/**
 * Records in the document (#298): `{ field: expr, … }` and `expr.field`.
 *
 * Every field access on a known record is resolved to that field's own expression, and a
 * record-valued name becomes one name per leaf, named with dots (`q.state.balance`).
 * Fields are lazy (an unread field is never evaluated) and
 * constants fold per field. Records passed to or returned by user functions (#316) stay record
 * values at run time: a call's argument is built here as a record expression, and a field of a
 * call's result is read with a run-time field access.
 */

/** At most this many fields in one record literal. */
export const MAX_FIELDS = 64;
/** At most this many expression nodes after resolving one statement or binding, so that projecting through blocks and `if` can't blow up. */
export const MAX_RESOLVED_NODES = 100_000;

/**
 * At most this many leaf fields in one record, nested ones included. Nested records can share
 * a shape (`{ a: r, b: r }`), so without this a few short lines could describe millions of fields.
 */
export const MAX_LEAVES = 2000;
const leafCounts = new WeakMap<Shape, number>();
export function leaves(shape: Shape): number {
  let n = leafCounts.get(shape);
  if (n === undefined) {
    n = 0;
    // An array field is one leaf (CALC-NESTED milestone 4b): its elements are counted by steps, not by shape.
    for (const t of shape.values()) n += isShape(t) ? leaves(t) : 1;
    leafCounts.set(shape, n);
  }
  return n;
}

/**
 * How many field comparisons `==` makes on records of this shape: one per field, nested fields
 * included, counting a shared sub-shape each time it is compared (#327). Infinity past a bound
 * or for string comparisons, whose byte cost depends on the runtime value.
 */
const comparisonCounts = new WeakMap<Shape, number>();
export function comparisons(shape: Shape): number {
  let n = comparisonCounts.get(shape);
  if (n === undefined) {
    n = 0;
    for (const t of shape.values()) n += 1 + (t === 'number' ? 0 : t === 'string' ? Infinity : isShape(t) ? comparisons(t) : arrayComparisons(t));
    if (n > Number.MAX_SAFE_INTEGER) n = Infinity;
    comparisonCounts.set(shape, n);
  }
  return n;
}
/**
 * At most how many steps `==` takes on an array field beyond the field's own step (milestone 4b):
 * one for the lengths, then one per element and its own comparisons, for the longest array.
 */
export function arrayComparisons(t: ArrayType): number {
  const n = 1 + MAX_ARRAY_LENGTH * (1 + elementComparisons(t));
  return n > Number.MAX_SAFE_INTEGER ? Infinity : n;
}
/**
 * At most how many steps `==` takes on two elements of an array of type `t`, beyond each element's
 * own step. Arrays of arrays (milestone 4c) have no static bound worth charging, so they are
 * Infinity: a closed comparison of them is folded on a trial budget, as records in functions are (#327).
 */
export function elementComparisons(t: ArrayType): number {
  return isRows(t) ? comparisons(t.rows) : isArrays(t) || t === 'strings' ? Infinity : 0;
}

/**
 * How many steps copying a fold/scan state of this shape takes (#482): one per field, nested
 * records' fields included. An array field is one step: arrays are immutable, so it is shared,
 * never copied (CALC-NESTED milestone 4b).
 */
const copyCounts = new WeakMap<Shape, number>();
export function copies(shape: Shape): number {
  let n = copyCounts.get(shape);
  if (n === undefined) {
    n = 0;
    // An array field is shared; one that holds records has them materialized, at a cost known only at run time (#529 review).
    for (const t of shape.values()) n += 1 + (isShape(t) ? copies(t) : isArrayType(t) && arrayHoldsRecords(t) ? Infinity : 0);
    if (n > Number.MAX_SAFE_INTEGER) n = Infinity;
    copyCounts.set(shape, n);
  }
  return n;
}

/** Fields whose type is unknown because their expression reads a name with an error: reading them reports nothing more. */
const unknownFields = new WeakMap<Shape, Set<string>>();
/** Mark a field whose type is unknown because of an error elsewhere (#316: a function result). */
export function isUnknown(shape: Shape, field: string): boolean { return !!unknownFields.get(shape)?.has(field); }
export function markUnknown(shape: Shape, field: string): void {
  if (!unknownFields.has(shape)) unknownFields.set(shape, new Set());
  unknownFields.get(shape)!.add(field);
}

/**
 * What an expression is, as far as records go. `unknown` is a name with an error or not defined yet;
 * other checks report it. `array` holds numbers; `strings` holds strings; `RowsOf` holds records (#507). `empty` retains
 * []'s unconstrained element type, not the current length of a typed array (#512).
 */
export type Type = FieldType | 'unknown';
export const isRows = (t: Type | undefined): t is RowsOf => typeof t === 'object' && !(t instanceof Map) && 'rows' in t;
/** An array of arrays (CALC-NESTED milestone 4c). */
export const isArrays = (t: Type | undefined): t is ArraysOf => typeof t === 'object' && !(t instanceof Map) && 'of' in t;
/** Any array type: of numbers, records or arrays, or `[]`'s open one. */
export const isArrayType = (t: Type | undefined): t is ArrayType => t === 'array' || t === 'strings' || t === 'empty' || isRows(t) || isArrays(t);
/** How many array levels a type nests (`[[1]]` is 2); bounded by MAX_TYPE_DEPTH. */
export function arrayDepth(t: ArrayType): number {
  let n = 1;
  for (let u: ArrayType = t; isArrays(u); u = u.of) n++;
  return n;
}
/** At most this many levels of arrays in one array type, as for records (MAX_TYPE_DEPTH in infer.ts). */
export const MAX_ARRAY_DEPTH = 64;
/** A fold's body is checked again at most this many times while `[]` in its state takes types (milestone 4c). */
const MAX_REFINES = 4;
/** And at most this many times in all for one expression, so nested folds stay cheap to check. */
const MAX_ALL_REFINES = 256;

/** A record-valued expression, kept apart until a field is read. */
type Form =
  | { k: 'lit'; fields: ReadonlyMap<string, Resolved> }
  /**
   * A record-valued name; its scalar fields are the names `name.field…`. `arrays`: for a document
   * record, the cells of document arrays, so an array field (`b.rates`, milestone 4b) is read as
   * that document array; a block local's array field is a local.
   */
  | { k: 'ref'; name: string; arrays?: (name: string) => ArrayCell | undefined }
  | { k: 'if'; conds: Expr[]; values: Form[] }
  | { k: 'block'; defs: LocalDefinition[]; result: Form }
  /** A record value computed at run time, such as a call to a function that returns one (#316). */
  | { k: 'expr'; expr: Expr };

export type Resolved =
  | { t: 'number' | 'string' | 'unknown'; expr: Expr }
  /** An array of numbers (#376), of records of shape `rows` (#507), or of arrays of type `of` (milestone 4c). */
  /** `open`: a literal whose every element reads a name with an error, so its element type isn't known. */
  | { t: 'array'; expr: Expr; rows?: Shape; empty?: true; of?: ArrayType; strings?: true; open?: true }
  | { t: 'record'; shape: Shape; form: Form; span: Span; label?: string };

/** Document names as the resolver sees them: a type, or undefined when the name isn't defined (yet). */
export type DocTypes = (name: string) => Type | undefined;

/** The document line where each block's text starts, for the blocks whose host gave one (#286). */
export type BlockLines = ReadonlyMap<string, number> & { readonly modules?: ReadonlyMap<string, string> };
/**
 * "line 7", as a message at `from` names the line of `at` (#772): the document's line when the host gave the
 * block's, or "module rates" when `at` belongs to a host-supplied module and `from` is outside it (#783).
 * Otherwise the line counts from 1 in its block, and the block is named unless the message is about it.
 */
export function lineName(at: Span, from: Span, lines: BlockLines): string {
  const moduleName = lines.modules?.get(at.block);
  if (moduleName !== undefined) return at.block === from.block ? `line ${at.line}` : `module ${moduleName}`;
  const first = lines.get(at.block);
  if (first !== undefined) return `line ${first + at.line - 1}`;
  return `line ${at.line}${at.block === from.block ? '' : ` of block ${at.block}`}`;
}
/** "in module rates" when crossing from the document into a host module (#783), otherwise "on line 7". */
export const linePlace = (at: Span, from: Span, lines: BlockLines): string =>
  at.block !== from.block && lines.modules?.has(at.block) ? `in ${lineName(at, from, lines)}` : `on ${lineName(at, from, lines)}`;
/** " (line 7)" or " (in module rates)" after a statement about `at`; nothing in a compiled expression (no `lines`). */
export const lineNote = (at: Span, from: Span, lines: BlockLines | undefined): string => {
  if (!lines) return '';
  return ` (${at.block !== from.block && lines.modules?.has(at.block) ? `in ${lineName(at, from, lines)}` : lineName(at, from, lines)})`;
};

type Layer = {
  vars: Map<string, Type>;
  /** The names are bound at run time (a `for` element, #507): a record-typed one is a run-time record value, never flattened. */
  runtime?: true;
  /** A block's locals, defined or not yet (rules 5 and 6 of CALC-BLOCKS). */
  declared?: Map<string, Span>;
  /** References to a local of this block before its definition; an error if that local is a record. */
  early?: { name: string; span: Span; self: boolean; call?: boolean }[];
  current?: string;
};

/**
 * `scoped`: names bound to a value at run time rather than to document names, such as `row` in a
 * generated table (#365). A record-typed one stays a run-time record value: its fields are read
 * with run-time field accesses, never flattened to document names. Block locals shadow them.
 * `arrays`: the expression of each array-valued document name (#376); a use reads it in place.
 */
type Context = { doc: DocTypes; sigs: Signatures; arrays?: (name: string) => ArrayCell | undefined; current?: string; selfRef?: Span; layers: Layer[]; problems: Diagnostic[]; warnings: Diagnostic[]; scoped?: ReadonlyMap<string, Type>; lengths?: (name: string) => number | undefined; lines?: BlockLines; negated?: Expr; negatedSpan?: Span; refines?: number };

const isShape = (t: Type): t is Shape => t instanceof Map;
/** An array type's element information, for a resolved array (milestones 4b, 4c). */
export const arrayExtras = (t: ArrayType): { rows?: Shape; empty?: true; of?: ArrayType; strings?: true } => (isRows(t) ? { rows: t.rows } : isArrays(t) ? { of: t.of } : t === 'strings' ? { strings: true } : t === 'empty' ? { empty: true } : {});
/** A resolved array of type `t`. */
const toArray = (expr: Expr, t: ArrayType): Resolved => ({ t: 'array', expr, ...arrayExtras(t) });
/** The type of an array's elements: a number, a record shape, an array type, or open (`[]`). */
export const elementType = (t: ArrayType): Type => (isRows(t) ? t.rows : isArrays(t) ? t.of : t === 'empty' ? 'unknown' : t === 'strings' ? 'string' : 'number');
/** An array type in a message: "an array of numbers", "an array of records { a }", "an array of arrays of numbers", "an empty array". */
export function arrayTypeName(t: ArrayType, depth = 0): string {
  if (depth > MAX_ARRAY_DEPTH) return 'an array of arrays';
  return t === 'strings' ? 'an array of strings' : t === 'array' ? 'an array of numbers' : t === 'empty' ? 'an empty array' : isRows(t) ? `an array of records { ${fieldList(t.rows)} }` : `an array of ${arrayTypeName(t.of, depth + 1).replace(/^an? /, '').replace(/^array/, 'arrays').replace(/^empty array/, 'empty arrays')}`;
}
/** The elements of an array type in a message, plural: "numbers", "records { a }", "arrays of numbers". */
function elementsName(t: ArrayType): string {
  return t === 'strings' ? 'strings' : t === 'array' ? 'numbers' : t === 'empty' ? 'anything' : isRows(t) ? `records { ${fieldList(t.rows)} }` : arrayTypeName(t.of).replace(/^an? /, '').replace(/^array/, 'arrays').replace(/^empty array/, 'empty arrays');
}
/**
 * Why two array types differ, phrased as "numbers and records { a }" (their elements), or
 * undefined. `[]` fits any array type, at any level.
 */
export function sameArray(a: ArrayType, b: ArrayType, seen = new Map<Shape, Set<Shape>>(), depth = 0): string | undefined {
  if (a === b || a === 'empty' || b === 'empty' || depth > MAX_ARRAY_DEPTH) return undefined;
  if (a === 'array' && b === 'array') return undefined;
  if (isRows(a) && isRows(b)) { const why = sameShape(a.rows, b.rows, seen); return why && `records { ${fieldList(a.rows)} } and { ${fieldList(b.rows)} }; ${why}`; }
  if (isArrays(a) && isArrays(b)) { const why = sameArray(a.of, b.of, seen, depth + 1); return why && `${elementsName(a)} and ${elementsName(b)}`; }
  return `${elementsName(a)} and ${elementsName(b)}`;
}
/** `a` with every `[]` that `b` types taking `b`'s type, at any level (milestones 4b, 4c). */
export function refineArray(a: ArrayType, b: ArrayType, seen = new Map<Shape, Map<Shape, Shape>>(), depth = 0): ArrayType {
  if (a === 'empty') return b;
  if (depth > MAX_ARRAY_DEPTH) return a;
  if (isRows(a) && isRows(b)) { const rows = refine(a.rows, b.rows, seen); return rows === a.rows ? a : { rows }; }
  if (isArrays(a) && isArrays(b)) { const of = refineArray(a.of, b.of, seen, depth + 1); return of === a.of ? a : { of }; }
  return a;
}
/** Whether an array type holds records, at any level. */
export function arrayHoldsRecords(t: ArrayType, depth = 0): boolean {
  return depth <= MAX_ARRAY_DEPTH && (isRows(t) || (isArrays(t) && arrayHoldsRecords(t.of, depth + 1)));
}
/** Whether an array type has a `[]` anywhere inside. */
function arrayHoldsEmpty(t: ArrayType, depth = 0): boolean {
  if (depth > MAX_ARRAY_DEPTH) return false;
  return t === 'empty' || (isRows(t) && holdsEmpty(t.rows)) || (isArrays(t) && arrayHoldsEmpty(t.of, depth + 1));
}
/** A field type in a message: "a number", "a record { a }", "an array of numbers", "an array of records { a }", "an empty array". */
export function fieldTypeName(t: FieldType): string {
  if (t === 'number' || t === 'string') return `a ${t}`;
  if (isShape(t)) return `a record { ${fieldList(t)} }`;
  return arrayTypeName(t);
}
const kindName = (t: FieldType): string => (t === 'number' || t === 'string' ? `a ${t}` : isShape(t) ? 'a record' : 'an array');
export const fieldList = (shape: Shape): string => [...shape.keys()].join(', ');

/** "a.b.c" for a name or a chain of field accesses on a name, `f(…)` for a call, otherwise undefined. */
export function describe(e: Expr): string | undefined {
  if (e.kind === 'ref') return e.name.startsWith(UNREAD) ? undefined : e.name; // a hidden local (#357) has no name to show
  if (e.kind === 'field') { const base = describe(e.of); return base && !base.endsWith(')') ? `${base}.${e.name}` : undefined; }
  if (e.kind === 'call') return `${e.fn}(…)`;
  return undefined;
}

export function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length]!;
}

function recordAsNumber(r: Extract<Resolved, { t: 'record' }>): string {
  const first = r.shape.keys().next().value as string;
  return r.label
    ? `"${r.label}" is a record { ${fieldList(r.shape)} }; use a field, such as ${r.label}.${first}`
    : `this is a record { ${fieldList(r.shape)} }; use one of its fields, such as .${first}`;
}

const ARRAY_AS_NUMBER = 'this is an array; use sum(…), len(…), mean(…), min(…) or max(…) to get a number from it';
/** Where an array can't go (#376), say what can be done instead; for records, name a column (#507). */
function arrayAsNumber(e: Expr, rows?: Shape, of?: ArrayType): string {
  const what = e.kind === 'ref' || e.kind === 'arrayRef' ? e.name : undefined;
  if (of) return `${what ? `"${what}"` : 'this'} is ${arrayTypeName({ of })}; use len(${what ?? '…'}), or reduce each element, such as sum(for row in ${what ?? '…'} do ${isArrays(of) ? 'len(row)' : 'sum(row)'})`;
  if (rows) return `${what ? `"${what}"` : 'this'} is an array of records { ${fieldList(rows)} }; use len(${what ?? '…'}), or a column, such as sum(for r in ${what ?? '…'} do r.${rows.keys().next().value as string})`;
  return what ? `"${what}" is an array; use sum(${what}), len(${what}), mean(${what}), min(${what}) or max(${what}) to get a number from it` : ARRAY_AS_NUMBER;
}

/** The numeric expression of `r`, or a placeholder after reporting why it isn't a number. */
function numeric(r: Resolved, cx: Context, message?: string): Expr {
  return asNumber(r, cx.problems, message);
}

/** Unconstrained [] values, including bindings and generic results (#512). */
const isEmptyArray = (r: Extract<Resolved, { t: 'array' }>): boolean => !!r.empty || (!r.rows && !r.of && r.expr.kind === 'array' && !r.expr.items.length);
/** An array's type for scopes and document names (#507, milestone 4c). */
export const arrayType = (r: Extract<Resolved, { t: 'array' }>): ArrayType => r.strings ? 'strings' : r.rows ? { rows: r.rows } : r.of ? { of: r.of } : isEmptyArray(r) ? 'empty' : 'array';
/** A value of type `t` read at run time by `expr`: a number, a record or an array (milestone 4c). */
function ofType(t: Type, expr: Expr, span: Span = expr.span): Resolved {
  if (isShape(t)) return { t: 'record', shape: t, form: { k: 'expr', expr }, span };
  if (isArrayType(t)) return toArray(expr, t);
  return { t, expr };
}
/** Reports an array type nested deeper than MAX_ARRAY_DEPTH (milestone 4c). */
function tooDeep(t: ArrayType, span: Span, cx: Context): boolean {
  if (arrayDepth(t) <= MAX_ARRAY_DEPTH) return false;
  cx.problems.push({ severity: 'error', span, message: `arrays nest at most ${MAX_ARRAY_DEPTH} deep; this one nests ${arrayDepth(t)}` });
  return true;
}
/** The hint for a reduction of an array of arrays (milestone 4c): `sum(for row in m do sum(row))`. */
function rowsHint(fn: string, of: ArrayType, arg: Expr): string {
  const what = describe(arg);
  const inner = isArrays(of) || isRows(of) || of === 'strings' ? `len(row)` : `${fn === 'len' ? 'sum' : fn}(row)`;
  return `${fn} needs an array of numbers; ${what ? `"${what}"` : 'this'} is ${arrayTypeName({ of })}: reduce each element first, such as ${fn}(for row in ${what ?? '…'} do ${inner})`;
}
/** The column hint for a reduction of an array of records (#507): `sum(for r in rows do r.bal)`. */
function columnHint(fn: string, rows: Shape, arg: Expr): string {
  const what = describe(arg);
  const field = [...rows].find(([, type]) => type === 'number')?.[0];
  if (!field) return `${fn} needs an array of numbers; ${what ? `"${what}"` : 'this'} is an array of records { ${fieldList(rows)} } with no numeric column`;
  return `${fn} needs an array of numbers; ${what ? `"${what}"` : 'this'} is an array of records { ${fieldList(rows)} }: use a column, such as ${fn}(for r in ${what ?? '…'} do r.${field})`;
}

/** The argument of `sum`, `len`, `mean`, `all` or `any` (#376): an array; of numbers, except for `len` (#507). */
function arrayArgument(fn: string, r: Resolved, cx: Context, arg: Expr): Expr {
  if (r.t === 'array' && (r.strings || r.rows || r.of) && fn !== 'len') {
    cx.problems.push({ severity: 'error', span: arg.span, message: r.strings ? `${fn} needs an array of numbers; this is an array of strings` : r.rows ? columnHint(fn, r.rows, arg) : rowsHint(fn, r.of!, arg) });
    return { kind: 'num', value: 0, span: arg.span };
  }
  if (r.t === 'array' || r.t === 'unknown') return r.expr;
  cx.problems.push({ severity: 'error', span: r.t === 'record' ? r.span : r.expr.span, message: `${fn} needs an array, such as [1, 2, 3], range(1, 10) or for x in … do …; this is ${r.t === 'record' ? 'a record' : typeName(r)}` });
  return { kind: 'num', value: 0, span: r.t === 'record' ? r.span : r.expr.span };
}

function lookup(name: string, span: Span, cx: Context): Type {
  for (let i = cx.layers.length - 1; i >= 0; i--) {
    const layer = cx.layers[i]!;
    const t = layer.vars.get(name);
    if (t !== undefined) return t;
    if (layer.declared?.has(name)) {
      layer.early!.push({ name, span, self: layer.current === name });
      return 'unknown';
    }
  }
  if (name === cx.current) { cx.selfRef ??= span; return 'unknown'; }
  // A built-in constant (pi, e) is a number unless a document name shadows it.
  return cx.doc(name) ?? (constant(name) !== undefined ? 'number' : 'unknown');
}

/** Prefix of the locals that keep a literal's unread fields for checking (#298): no user name can start with it. */
export const UNREAD = '#';
/** A record's name for messages; a hidden local (#357) has none, so messages say "the record". */
const labelOf = (name: string): { label?: string } => (name.startsWith(UNREAD) ? {} : { label: name });

/**
 * `form.field`, where `type` is that field's type in the form's shape. With `keep`, a literal's
 * other fields stay as unused locals around the result: never evaluated (D2), but still checked
 * for names, calls and scope like any source text.
 */
function project(form: Form, field: string, type: FieldType, span: Span, label?: string, keep = false): Resolved {
  const sub = label ? `${label}.${field}` : undefined;
  const array = (expr: Expr): Resolved => toArray(expr, type as ArrayType);
  switch (form.k) {
    case 'lit': {
      const chosen = form.fields.get(field)!;
      if (!keep) return chosen;
      const defs: LocalDefinition[] = [];
      for (const [name, other] of form.fields) {
        if (name === field) continue;
        const expr = checked(other);
        defs.push({ name: `${UNREAD}${defs.length}`, nameSpan: expr.span, expr, span: expr.span });
      }
      if (!defs.length) return chosen;
      if (chosen.t === 'record') return { ...chosen, form: { k: 'block', defs, result: chosen.form } };
      return { ...chosen, expr: { kind: 'block', defs, result: chosen.expr, span: chosen.expr.span } };
    }
    case 'ref': {
      const name = `${form.name}.${field}`;
      if (isShape(type)) return { t: 'record', shape: type, form: { k: 'ref', name, ...(form.arrays ? { arrays: form.arrays } : {}) }, span, ...labelOf(name) };
      if (type === 'number' || type === 'string') return { t: type, expr: { kind: 'ref', name, span } };
      // A document record's array field is a document array (milestone 4b), read where it is used.
      const cell = form.arrays?.(name);
      return array(cell ? { kind: 'arrayRef', name, cell, span } : { kind: 'ref', name, span });
    }
    case 'if': {
      const values = form.values.map(v => project(v, field, type, span, sub, keep));
      if (isShape(type)) return { t: 'record', shape: type, form: { k: 'if', conds: form.conds, values: values.map(v => (v as Extract<Resolved, { t: 'record' }>).form) }, span, ...(sub ? { label: sub } : {}) };
      const args: Expr[] = [];
      form.conds.forEach((c, i) => args.push(c, (values[i] as { expr: Expr }).expr));
      args.push((values[values.length - 1] as { expr: Expr }).expr);
      return ofType(type, { kind: 'if', args, span });
    }
    case 'expr': {
      const expr: Expr = { kind: 'field', of: form.expr, name: field, nameSpan: span, span };
      return ofType(type, expr);
    }
    case 'block': {
      const inner = project(form.result, field, type, span, sub, keep);
      if (inner.t === 'record') return { ...inner, form: { k: 'block', defs: form.defs, result: inner.form } };
      return { ...inner, expr: { kind: 'block', defs: form.defs, result: inner.expr, span } };
    }
  }
}

/** `of.field`, reporting an unknown field. */
function access(of: Extract<Resolved, { t: 'record' }>, field: string, nameSpan: Span, span: Span, cx: Context): Resolved {
  const type = of.shape.get(field);
  if (type === undefined) {
    const close = [...of.shape.keys()].filter(f => distance(f, field) <= 2).sort((a, b) => distance(a, field) - distance(b, field))[0];
    cx.problems.push({ severity: 'error', span: nameSpan, message: `${of.label ? `"${of.label}"` : 'the record'} has no field "${field}"${close ? `; did you mean "${close}"?` : ';'} It has ${fieldList(of.shape)}` });
    return { t: 'unknown', expr: { kind: 'num', value: 0, span } };
  }
  const r = project(of.form, field, type, span, of.label, true);
  return r.t === 'number' && unknownFields.get(of.shape)?.has(field) ? { t: 'unknown', expr: r.expr } : r;
}

/**
 * Why two shapes differ, or undefined. Shapes from function results can share subshapes and
 * describe exponentially many fields (#316), so each pair of subshapes is compared once.
 */
export function sameShape(a: Shape, b: Shape, seen = new Map<Shape, Set<Shape>>()): string | undefined {
  if (a === b || seen.get(a)?.has(b)) return undefined;
  if (!seen.has(a)) seen.set(a, new Set());
  seen.get(a)!.add(b);
  for (const [name, t] of a) {
    const u = b.get(name);
    if (u === undefined) return `only one has "${name}"`;
    const why = sameField(name, t, u, seen);
    if (why) return why;
  }
  for (const name of b.keys()) if (!a.has(name)) return `only one has "${name}"`;
  return undefined;
}

/** Why two field types differ, or undefined; `[]` fits an array of any element type (milestone 4b). */
function sameField(name: string, t: FieldType, u: FieldType, seen: Map<Shape, Set<Shape>>): string | undefined {
  if (kindName(t) !== kindName(u)) return `"${name}" is ${kindName(t)} in one and ${kindName(u)} in the other`;
  if (isShape(t) && isShape(u)) { const inner = sameShape(t, u, seen); return inner && `in "${name}", ${inner}`; }
  if (!isArrayType(t) || !isArrayType(u)) return undefined;
  if (isRows(t) && isRows(u)) { const inner = sameShape(t.rows, u.rows, seen); return inner && `in the records of "${name}", ${inner}`; }
  return sameArray(t, u, seen) ? `"${name}" is ${fieldTypeName(t)} in one and ${fieldTypeName(u)} in the other` : undefined;
}

/**
 * `a`, with each `[]` field (`'empty'`) that `b` has as a typed array taking `b`'s type, nested
 * records included (milestone 4b): the branches `{ xs: [] }` and `{ xs: rows }` give `{ xs: rows }`.
 * The shapes already match (`sameShape`). Returns `a` itself when nothing changes.
 */
export function refine(a: Shape, b: Shape, seen = new Map<Shape, Map<Shape, Shape>>()): Shape {
  // Shapes can share subshapes and describe exponentially many fields (#316): only shapes with a
  // `[]` field somewhere are walked, and each pair of subshapes once.
  if (a === b || !holdsEmpty(a)) return a;
  const done = seen.get(a)?.get(b);
  if (done) return done;
  if (!seen.has(a)) seen.set(a, new Map());
  seen.get(a)!.set(b, a);
  let out: Map<string, FieldType> | undefined;
  for (const [name, t] of a) {
    const u = b.get(name);
    const next = u === undefined ? t : refineField(t, u, seen);
    if (next !== t) (out ??= new Map(a)).set(name, next);
  }
  if (out) for (const name of unknownFields.get(a) ?? []) markUnknown(out, name);
  const result = out ?? a;
  seen.get(a)!.set(b, result);
  return result;
}
/** One field type of `refine`: `[]` takes a typed array's type; records and arrays of records are refined inside. */
function refineField(t: FieldType, u: FieldType, seen: Map<Shape, Map<Shape, Shape>>): FieldType {
  if (isShape(t)) return isShape(u) ? refine(t, u, seen) : t;
  if (!isArrayType(t) || !isArrayType(u)) return t;
  return refineArray(t, u, seen);
}
/** Whether a shape has a field typed by `[]`, in nested records and arrays of records too; memoized per shape. */
const emptyHolders = new WeakMap<Shape, boolean>();
function holdsEmpty(shape: Shape): boolean {
  let v = emptyHolders.get(shape);
  if (v === undefined) {
    emptyHolders.set(shape, false);
    v = [...shape.values()].some(t => (isShape(t) ? holdsEmpty(t) : isArrayType(t) && arrayHoldsEmpty(t)));
    emptyHolders.set(shape, v);
  }
  return v;
}

/** "with different fields", or "of different types" when only a field's type differs (milestone 4b). */
const differ = (a: Shape, b: Shape): string => (fieldList(a) === fieldList(b) ? 'of different types' : 'with different fields');
/** ": { a } and { b }" when the field lists differ, otherwise nothing. */
const lists = (a: Shape, b: Shape): string => (fieldList(a) === fieldList(b) ? '' : `: { ${fieldList(a)} } and { ${fieldList(b)} }`);

/** Whether `e` is `none` where its value comes from: itself, a block's result or a branch of an `if` (#547). */
export function endsInNone(e: Expr): boolean {
  return e.kind === 'none' || (e.kind === 'block' && endsInNone(e.result))
    || (e.kind === 'if' && e.args.some((a, i) => (i % 2 === 1 || i === e.args.length - 1) && endsInNone(a)));
}
/** `none` where a string, a record or an array is expected (#547): only a number can be missing. */
export const onlyNumbers = (other: string): string => `none stands for a missing number, so it can't take the place of ${other}`;

type RecordResolved = Extract<Resolved, { t: 'record' }>;
/**
 * What `==` decides about two operands before run time (R7, #327), shared by `!=` and `in` (#423).
 * `numbers`: compared as numbers. `records`: compared field by field, costing `steps`. `arrays`
 * (#507): compared by length, then element by element, each element costing `steps` more. `unknown`:
 * a side reads a name with an error, so nothing more is said. The rest can never be compared:
 * `kind` (a record and a number), `shape` (records with different fields), `mixed` (an array and
 * something else, or arrays of different element types).
 */
type Equality =
  | { k: 'numbers' }
  | { k: 'records' | 'strings'; steps: number }
  | { k: 'arrays'; steps: number }
  | { k: 'unknown' }
  | { k: 'mixed'; why: string }
  | { k: 'kind'; record: RecordResolved }
  | { k: 'shape'; left: Shape; right: Shape; why: string };

function equality(left: Resolved, right: Resolved): Equality {
  if (left.t === 'string' || right.t === 'string') {
    if (left.t === 'unknown' || right.t === 'unknown') return { k: 'unknown' };
    return left.t === right.t ? { k: 'strings', steps: Infinity }
      : { k: 'mixed', why: `${typeName(left)} can't be compared with ${typeName(right)}` };
  }
  if (left.t === 'array' || right.t === 'array') {
    if (left.t === 'unknown' || right.t === 'unknown') return { k: 'unknown' };
    if (left.t !== 'array' || right.t !== 'array') return { k: 'mixed', why: `${typeName(left)} can't be compared with ${typeName(right)}` };
    // `[]` fits any element type, at any level (milestone 4c).
    const a = arrayType(left), b = arrayType(right);
    if (sameArray(a, b)) {
      const why = isRows(a) && isRows(b) && sameShape(a.rows, b.rows);
      return why ? { k: 'mixed', why: `arrays of records ${differ(a.rows, b.rows)} can't be compared${lists(a.rows, b.rows)}; ${why}` }
        : { k: 'mixed', why: `arrays of different element types can't be compared: ${typeName(left)} and ${typeName(right)}` };
    }
    return { k: 'arrays', steps: elementComparisons(refineArray(a, b)) };
  }
  if (left.t === 'record' || right.t === 'record') {
    if (left.t === 'unknown' || right.t === 'unknown') return { k: 'unknown' };
    if (left.t !== 'record' || right.t !== 'record') return { k: 'kind', record: (left.t === 'record' ? left : right) as RecordResolved };
    const why = sameShape(left.shape, right.shape);
    return why ? { k: 'shape', left: left.shape, right: right.shape, why } : { k: 'records', steps: comparisons(left.shape) };
  }
  return { k: 'numbers' };
}

/**
 * An element of an array, for typing (#423): a number, or a run-time record of the array's element
 * shape (#507). `at`: the expression that reads it.
 */
function elementOf(array: Extract<Resolved, { t: 'array' }>, at: Expr = array.expr): Resolved {
  if (array.strings) return { t: 'string', expr: at };
  if (array.of) return toArray(at, array.of);
  return array.rows ? { t: 'record', shape: array.rows, form: { k: 'expr', expr: at }, span: at.span } : { t: 'number', expr: at };
}

/** A type in a message: "a number", "a record { a, b }", "an array"; `plural` for an array's elements. */
function typeName(r: Resolved, plural = false): string {
  if (r.t === 'string') return plural ? 'strings' : 'a string';
  if (r.t === 'array' && r.strings) return plural ? 'arrays of strings' : 'an array of strings';
  if (r.t === 'record') return `${plural ? 'records' : 'a record'} { ${fieldList(r.shape)} }`;
  if (r.t === 'array') {
    if (r.of) { const name = arrayTypeName({ of: r.of }); return plural ? name.replace(/^an array/, 'arrays') : name; }
    return r.rows ? `${plural ? 'arrays' : 'an array'} of records { ${fieldList(r.rows)} }` : plural ? 'arrays' : 'an array';
  }
  return plural ? 'numbers' : 'a number';
}

/**
 * The length of an array known from its text (#507): a literal without left-out elements, a `for`
 * without a filter over one, or a document array that is one. Used to warn that `==` is always 0.
 */
export function literalLength(e: Expr, lengths?: (name: string) => number | undefined, depth = 0): number | undefined {
  if (depth > 64) return undefined;
  if (e.kind === 'array') return e.items.some(i => i.kind === 'skip' || i.kind === 'if') ? undefined : e.items.length;
  if (e.kind === 'for' && !e.filter && !hasSkip(e.body)) return literalLength(e.source, lengths, depth + 1);
  if (e.kind === 'arrayRef' && e.cell.expr) return literalLength(e.cell.expr, lengths, depth + 1);
  if (e.kind === 'arrayRef' || e.kind === 'ref') return lengths?.(e.name);
  return undefined;
}
/** Whether a `for` body can leave its element out (#396): a skip in a tail position. */
function hasSkip(e: Expr): boolean {
  if (e.kind === 'skip') return true;
  if (e.kind === 'if') return e.args.some((a, i) => (i % 2 === 1 || i === e.args.length - 1) && hasSkip(a));
  if (e.kind === 'block') return hasSkip(e.result);
  return false;
}

/**
 * `e in xs` (#423): 1 when some element `x` of `xs` has `x == e`. It is typed as `e == x` would be,
 * for an element `x`, except that every pair `==` refuses is an error here too, worded for `in`: the
 * left side's type must be the element type, or the result could never be 1.
 */
/** The elements of an array known from its text (milestone 4c): a literal without left-out elements, or a document array that is one. */
function literalItems(e: Expr, depth = 0): readonly Expr[] | undefined {
  if (depth > 64) return undefined;
  if (e.kind === 'array') return e.items.some(i => i.kind === 'skip' || i.kind === 'if') ? undefined : e.items;
  if (e.kind === 'arrayRef' && e.cell.expr) return literalItems(e.cell.expr, depth + 1);
  return undefined;
}
/** The lengths of document arrays known from their text, except for names a local shadows. */
const lengthsIn = (cx: Context) => (name: string): number | undefined => (cx.layers.some(layer => layer.vars.has(name) || layer.declared?.has(name)) ? undefined : cx.lengths?.(name));

function membership(e: Extract<Expr, { kind: 'bin' }>, left: Resolved, right: Resolved, fail: (message: string, span?: Span) => Resolved, operand: (r: Resolved) => Expr, cx: Context): Resolved {
  if (right.t === 'unknown') return { t: 'unknown', expr: { ...e, left: operand(left), right: right.expr } };
  if (right.t !== 'array') return fail(`in needs an array on the right, such as [1, 2, 3] or a checkbox group's input; this is ${typeName(right)}`, right.t === 'record' ? right.span : right.expr.span);
  // `[]` holds no elements of any type, so it takes the left side's (#507): `{ a: 1 } in []` is 0.
  const element = isEmptyArray(right) && left.t === 'string' ? left
    : isEmptyArray(right) && left.t === 'record'
    ? { t: 'record' as const, shape: left.shape, form: { k: 'expr' as const, expr: right.expr }, span: right.expr.span }
    : isEmptyArray(right) && left.t === 'array' ? toArray(right.expr, arrayType(left)) : elementOf(right);
  if (left.t === 'array' && element.t !== 'array') return fail(`"in" compares ${typeName(left)} with an array of ${typeName(element, true)}; the types can never be equal`);
  const check = equality(left, element);
  if (check.k === 'unknown' || left.t === 'unknown') return { t: 'unknown', expr: { ...e, left: operand(left), right: right.expr } };
  if (check.k === 'numbers') return { t: 'number', expr: { ...e, left: operand(left), right: right.expr } };
  if (check.k === 'records' || check.k === 'strings') return { t: 'number', expr: { ...e, left: operand(left), right: right.expr, compareSteps: check.steps } };
  if (check.k === 'arrays') {
    // An array in an array of arrays (milestone 4c): compared by length, then element by element.
    // Lengths known from the text that rule out every element make the result always 0: warn, as `==` does.
    const l = literalLength(operand(left), cx.lengths && lengthsIn(cx));
    const items = literalItems(right.expr);
    if (l !== undefined && items?.length) {
      const ls = items.map(i => literalLength(i, cx.lengths && lengthsIn(cx)));
      if (ls.every(n => n !== undefined && n !== l)) {
        const all = ls.every(n => n === ls[0]);
        const negated = cx.negated === e;
        cx.warnings.push({ severity: 'warning', span: negated ? (cx.negatedSpan ?? e.span) : e.span, message: `always ${negated ? 1 : 0}: ${describe(e.left) ?? 'the left side'} has ${l} element${l === 1 ? '' : 's'}, ${all ? `every element of the array has ${ls[0]}` : `no element of the array has ${l}`}` });
      }
    }
    // The cost of comparing two arrays depends on their lengths; a closed one is folded on a trial budget (#327).
    return { t: 'number', expr: { ...e, left: operand(left), right: right.expr, compareSteps: Infinity } };
  }
  const detail = check.k === 'shape' ? `; ${check.why}` : '';
  return fail(`"in" compares ${typeName(left)} with an array of ${typeName(element, true)}; the types can never be equal${detail}`);
}

function resolve(e: Expr, cx: Context): Resolved {
  const num = (x: Expr): Expr => numeric(resolve(x, cx), cx);
  switch (e.kind) {
    case 'str': return { t: 'string', expr: e };
    case 'num':
    // A missing number is a number (#547): where it can go is checked by the analysis in missing.ts.
    case 'none': return { t: 'number', expr: e };
    case 'coalesce': return { t: 'number', expr: { ...e, left: num(e.left), right: num(e.right) } };
    case 'arrayRef': { const t = cx.doc(e.name); return toArray(e, isArrayType(t) ? t : 'array'); }
    // A left-out element (#396) fits the other branches of its if, whatever their type (#507).
    case 'skip': return { t: 'unknown', expr: e };
    case 'ref': {
      const scoped = cx.scoped?.get(e.name);
      if (scoped !== undefined && !cx.layers.some(layer => layer.vars.has(e.name) || layer.declared?.has(e.name)))
        return isShape(scoped) ? { t: 'record', shape: scoped, form: { k: 'expr', expr: e }, span: e.span, ...labelOf(e.name) }
          : ofType(scoped, e);
      const t = lookup(e.name, e.span, cx);
      if (isArrayType(t)) {
        // A document array is read where it is used (#376); a block local stays a local.
        // It stays a read of that name, evaluated in document scope, so this expression's locals
        // can't capture the names the array reads.
        const local = cx.layers.some(l => l.vars.has(e.name));
        const cell = local ? undefined : cx.arrays?.(e.name);
        return toArray(cell ? { kind: 'arrayRef', name: e.name, cell, span: e.span } : e, t);
      }
      if (isShape(t)) {
        // A `for` element (#507) is a run-time record: its fields are read at run time, never as names.
        const layer = [...cx.layers].reverse().find(l => l.vars.has(e.name));
        // A pattern's hidden element (#809) has no name to show.
        if (layer?.runtime) return { t: 'record', shape: t, form: { k: 'expr', expr: e }, span: e.span, ...labelOf(e.name) };
        // A document record's array fields are document arrays (milestone 4b); a block local's are locals.
        const arrays = layer ? undefined : cx.arrays;
        return { t: 'record', shape: t, form: { k: 'ref', name: e.name, ...(arrays ? { arrays } : {}) }, span: e.span, ...labelOf(e.name) };
      }
      return { t, expr: e };
    }
    case 'neg': return { t: 'number', expr: { ...e, arg: num(e.arg) } };
    case 'not':
      // `x not in xs` (#423) warns "always 1" where `x in xs` would warn "always 0" (milestone 4c).
      if (e.arg.kind === 'bin' && e.arg.op === 'in') { cx.negated = e.arg; cx.negatedSpan = e.span; }
      return { t: 'number', expr: { ...e, arg: num(e.arg) } };
    case 'bin': {
      const left = resolve(e.left, cx);
      const beforeRight = cx.problems.length;
      const right = resolve(e.right, cx);
      const fail = (message: string, span = e.span): Resolved => {
        cx.problems.push({ severity: 'error', span, message });
        return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
      };
      const operand = (r: Resolved): Expr => (r.t === 'record' ? toExpr(r) : r.expr);
      if (e.op === 'in') {
        // The right operand already explains why it is invalid; don't diagnose its recovery type (#425).
        if (cx.problems.length > beforeRight) return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
        return membership(e, left, right, fail, operand, cx);
      }
      if (e.op === '==' || e.op === '!=') {
        const check = equality(left, right);
        // A string, a record or an array is never missing (#547).
        const none = e.left.kind === 'none' ? { at: e.left, other: right } : e.right.kind === 'none' ? { at: e.right, other: left } : undefined;
        if (none && (check.k === 'mixed' || check.k === 'kind')) return fail(onlyNumbers(typeName(none.other)), none.at.span);
        if (check.k === 'mixed') return fail(check.why);
        if (check.k === 'arrays') {
          // Arrays compare by length, then element by element (#507). Lengths known from the text that
          // differ make the result always 0: almost always a mistake, so say so (the result is still right).
          // A block local or loop name that shadows a document array is not that array.
          const lengths = (name: string): number | undefined => (cx.layers.some(layer => layer.vars.has(name) || layer.declared?.has(name)) ? undefined : cx.lengths?.(name));
          const l = literalLength(operand(left), lengths), r = literalLength(operand(right), lengths);
          if (l !== undefined && r !== undefined && l !== r)
            cx.warnings.push({ severity: 'warning', span: e.span, message: `always ${e.op === '==' ? 0 : 1}: ${describe(e.left) ?? 'the left side'} has ${l} element${l === 1 ? '' : 's'}, ${describe(e.right) ?? 'the right side'} has ${r}` });
          return { t: 'number', expr: { ...e, left: operand(left), right: operand(right), compareSteps: check.steps, compareArrays: true } };
        }
        if (check.k === 'unknown') return { t: 'unknown', expr: { ...e, left: operand(left), right: operand(right) } };
        // Records compare structurally at run time (#327); their shapes must match.
        if (check.k === 'kind') return fail(`${check.record.label ? `"${check.record.label}"` : 'a record'} { ${fieldList(check.record.shape)} } can't be compared with a number`);
        if (check.k === 'shape') return fail(`records ${differ(check.left, check.right)} can't be compared${lists(check.left, check.right)}; ${check.why}`);
        if (check.k === 'records' || check.k === 'strings') return { t: 'number', expr: { ...e, left: operand(left), right: operand(right), compareSteps: check.steps } };
      }
      const hint = (r: Resolved) => (e.op === '+' && r.t === 'string' ? PLUS_STRING : undefined);
      return { t: 'number', expr: { ...e, left: numeric(left, cx, hint(left)), right: numeric(right, cx, hint(right)) } };
    }
    case 'call': {
      const root = e.qualifier;
      if (root && (cx.scoped?.has(root) || cx.layers.some(l => l.vars.has(root) || l.declared?.has(root))))
        cx.problems.push({ severity: 'error', span: e.span, message: `"${root}" is a local name here, not a module` });
      // A record local of the same name hides the function (#298); flattening removes it from later scope checks, so check here.
      for (let i = cx.layers.length - 1; !root && i >= 0; i--) {
        const layer = cx.layers[i]!;
        const t = layer.vars.get(e.fn);
        if (t !== undefined) {
          if (isShape(t)) cx.problems.push({ severity: 'error', span: e.span, message: `"${e.fn}" is a record here, not a function` });
          break;
        }
        if (layer.declared?.has(e.fn)) { layer.early!.push({ name: e.fn, span: e.span, self: false, call: true }); break; }
      }
      // Functions over arrays (#376): `range(a, b)` makes one; `sum`, `len`, `mean`, `all`, `any`, and
      // `min`/`max` with a single argument, take one.
      // A user function of the same name, defined above, takes precedence (#376), also when it has an error (#675).
      if (arrayFunction(e.fn) && cx.sigs(e.fn) === undefined) {
        // A wrong number of arguments is reported with the other call checks.
        if (!takes(arrayFunction(e.fn)!, e.args.length)) return { t: e.fn === 'range' ? 'array' : e.fn === 'text' || e.fn === 'join' ? 'string' : 'number', expr: e };
        if (e.fn === 'range') return { t: 'array', expr: { ...e, args: e.args.map(a => numeric(resolve(a, cx), cx)) } };
        // isNone (#547) takes one number, missing or not.
        if (e.fn === 'isNone') return { t: 'number', expr: { ...e, args: [num(e.args[0]!)] } };
        if (e.fn === 'text') {
          const problem = formatProblem(e);
          if (problem) cx.problems.push({ severity: 'error', ...problem });
          return { t: 'string', expr: { ...e, args: [num(e.args[0]!), e.args[1]!] } };
        }
        if (e.fn === 'join') return { t: 'string', expr: { ...e, args: e.args.map(a => {
          const r = resolve(a, cx);
          if (r.t === 'string' || r.t === 'unknown') return r.expr;
          cx.problems.push({ severity: 'error', span: a.span, message: joinProblem(typeName(r), r.t === 'number', describe(a)) });
          return { kind: 'str', value: '', span: a.span };
        }) } };
        return { t: 'number', expr: { ...e, args: e.args.map(a => arrayArgument(e.fn, resolve(a, cx), cx, a)) } };
      }
      if ((e.fn === 'min' || e.fn === 'max') && e.args.length === 1) {
        const only = resolve(e.args[0]!, cx);
        if (only.t === 'array') return { t: 'number', expr: { ...e, args: [arrayArgument(e.fn, only, cx, e.args[0]!)] } };
        return { t: 'number', expr: { ...e, args: [numeric(only, cx)] } };
      }
      if (builtin(e.fn)) return { t: 'number', expr: { ...e, args: e.args.map(a => numeric(resolve(a, cx), cx)) } };
      // A user function (#316): records and arrays (#406) pass as run-time values, checked against its signature.
      const { args, expr } = moduleArguments<Type>(e, arg => {
        const a = resolve(arg, cx);
        return { t: a.t === 'record' ? a.shape : a.t === 'array' ? arrayType(a) : a.t, e: checked(a) };
      }, t => isShape(t) ? t : undefined, (span, message) => cx.problems.push({ severity: 'error', span, message }));
      const sig = cx.sigs(e.fn);
      // A function with an error, or a wrong number of arguments: other checks report it.
      if (!sig || sig.params.length !== args.length) return { t: 'unknown', expr };
      // `[]` fits an array of any element type, so it is checked as one (#507).
      const { result, problems } = checkCall(e.authored?.name ?? e.fn, sig, args.map(a => a.t), e.authored?.hidden);
      for (const p of problems) cx.problems.push({ severity: 'error', span: p.index === undefined ? e.span : e.moduleKeys ? e.args[0]!.span : e.args[p.index]!.span, message: p.message });
      if (problems.length) return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
      // A result's fields are counted only where they become names (`tooManyFields`): reading one stays cheap.
      return ofType(result, expr, e.span);
    }
    case 'if': {
      const all = e.args.map(a => resolve(a, cx));
      const conds: Expr[] = [], values: Resolved[] = [];
      all.forEach((r, i) => (i % 2 === 0 && i < all.length - 1 ? conds.push(numeric(r, cx)) : values.push(r)));
      const records = values.filter((v): v is Extract<Resolved, { t: 'record' }> => v.t === 'record');
      const strings = values.some(v => v.t === 'string');
      // `none` joins numbers only (#547): the branch that gives it is the one to change.
      const other = values.find(v => v.t === 'string' || v.t === 'record' || v.t === 'array');
      const none = other && values.findIndex((v, i) => v.t === 'number' && endsInNone(e.args[i === values.length - 1 ? e.args.length - 1 : 2 * i + 1]!));
      if (other && none !== undefined && none >= 0) {
        cx.problems.push({ severity: 'error', span: e.args[none === values.length - 1 ? e.args.length - 1 : 2 * none + 1]!.span, message: onlyNumbers(typeName(other)) });
        return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
      }
      if (strings && values.some(v => v.t !== 'string' && v.t !== 'unknown')) {
        cx.problems.push({ severity: 'error', span: e.span, message: 'a string branch of if requires strings in all branches' });
        return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
      }
      // Arrays (#376): every branch an array (or of unknown type), or none.
      if (values.some(v => v.t === 'array')) {
        if (values.some(v => v.t === 'number' || v.t === 'record')) {
          cx.problems.push({ severity: 'error', span: e.span, message: 'the branches of if must all be arrays, all numbers, or all records with the same fields' });
          return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
        }
        // Every branch holds the same element type (#507); `[]` fits any.
        let type: ArrayType = 'empty';
        for (const [i, v] of values.entries()) {
          if (v.t !== 'array') continue;
          const at = e.args[i === values.length - 1 ? e.args.length - 1 : 2 * i + 1]!.span;
          const t = arrayType(v);
          const why = sameArray(type, t);
          if (why) {
            cx.problems.push({ severity: 'error', span: at, message: `the branches of if give arrays of different element types: ${why}` });
            return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
          }
          type = refineArray(type, t);
        }
        const args: Expr[] = [];
        conds.forEach((c, i) => args.push(c, (values[i] as { expr: Expr }).expr));
        args.push((values[values.length - 1] as { expr: Expr }).expr);
        return toArray({ ...e, args }, type);
      }
      if (!records.length) {
        const args: Expr[] = [];
        conds.forEach((c, i) => args.push(c, (values[i] as { expr: Expr }).expr));
        args.push((values[values.length - 1] as { expr: Expr }).expr);
        // Every branch reads a name with an error (#331): the type is unknown, not a number.
        return { t: strings ? 'string' : values.every(v => v.t === 'unknown') ? 'unknown' : 'number', expr: { ...e, args } };
      }
      // A branch of unknown type (it reads a name with an error, #331) is not a mismatch: it takes
      // the known branches' shape, so the record still works when another branch is taken, and
      // reading a field of the unknown branch reaches its error.
      if (values.some(v => v.t === 'number')) {
        cx.problems.push({ severity: 'error', span: e.span, message: 'the branches of if must all be records with the same fields, or all numbers' });
        return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
      }
      let shape = records[0]!.shape;
      for (const r of records.slice(1)) {
        const why = sameShape(shape, r.shape);
        if (!why) shape = refine(shape, r.shape);
        if (why) {
          cx.problems.push({ severity: 'error', span: r.span, message: `the branches of if give records ${differ(shape, r.shape)}${lists(shape, r.shape)}; ${why}` });
          return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
        }
      }
      return { t: 'record', shape, form: { k: 'if', conds, values: values.map((v): Form => (v.t === 'record' ? v.form : { k: 'expr', expr: v.expr })) }, span: e.span };
    }
    case 'block': return resolveBlock(e, cx);
    case 'record': {
      const fields = new Map<string, Resolved>();
      const shape = new Map<string, FieldType>();
      for (const f of e.fields) {
        // A field holds a number, a record, or an array (CALC-NESTED milestone 4b).
        const r = resolve(f.expr, cx);
        fields.set(f.name, r);
        shape.set(f.name, r.t === 'record' ? r.shape : r.t === 'array' ? arrayType(r) : r.t === 'string' ? 'string' : 'number');
        if (r.t === 'unknown') { if (!unknownFields.has(shape)) unknownFields.set(shape, new Set()); unknownFields.get(shape)!.add(f.name); }
      }
      if (leaves(shape) > MAX_LEAVES) {
        cx.problems.push({ severity: 'error', span: e.span, message: `this record has ${leaves(shape)} numeric fields in all, nested ones included (limit ${MAX_LEAVES})` });
        return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
      }
      return { t: 'record', shape, form: { k: 'lit', fields }, span: e.span };
    }
    case 'with': {
      const base = resolve(e.base, cx), rec = resolve(e.rec, cx);
      const array = base.t === 'array' ? base : rec.t === 'array' ? rec : undefined;
      if (array) {
        cx.problems.push({ severity: 'error', span: array.expr.span, message: 'with works on records; this is an array' });
        return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
      }
      return derive(e, base, rec, cx);
    }
    case 'array': {
      // An array of numbers (#376), of records of one shape (#507) or of arrays of one type (milestone
      // 4c, ragged allowed); every element has the first one's type.
      let first: { r: Resolved; index: number } | undefined;
      // The element shape, refined by later elements: `[{ xs: [] }, { xs: rows }]` holds `{ xs: rows }` (milestone 4b).
      let refined: Shape | undefined;
      // The element array type, refined likewise: `[[], [1]]` holds arrays of numbers (milestone 4c).
      let arrays: ArrayType | undefined;
      const items = e.items.map((item, index) => {
        const r = resolve(item, cx);
        const placeholder: Expr = { kind: 'num', value: 0, span: item.span };
        if (r.t === 'unknown') return r.expr;
        if (!first) { first = { r, index }; if (r.t === 'record') refined = r.shape; if (r.t === 'array') arrays = arrayType(r); }
        else {
          // Records are checked against the shape so far, refined by earlier elements (#527 review).
          const why = first.r.t !== r.t ? '' : r.t === 'record' ? sameShape(refined!, r.shape) : r.t === 'array' ? sameArray(arrays!, arrayType(r)) : undefined;
          if (why !== undefined) {
            const was = first.r.t === 'array' ? arrayTypeName(arrays!) : typeName(first.r);
            // `none` among strings, records or arrays (#547), whichever comes first.
            if (first.r.t !== r.t && (endsInNone(item) || endsInNone(e.items[first.index]!))) {
              const here = endsInNone(item);
              cx.problems.push({ severity: 'error', span: (here ? item : e.items[first.index]!).span, message: onlyNumbers(here ? was : typeName(r)) });
              return placeholder;
            }
            cx.problems.push({ severity: 'error', span: item.span, message: `every element of an array has the same type: element ${first.index + 1} is ${was}, element ${index + 1} is ${r.t === 'array' ? arrayTypeName(arrayType(r)) : typeName(r)}${why && r.t !== 'array' ? `; ${why}` : ''}` });
            return placeholder;
          }
          if (r.t === 'record') refined = refine(refined!, r.shape);
          if (r.t === 'array') arrays = refineArray(arrays!, arrayType(r));
        }
        return r.t === 'record' ? toExpr(r) : r.expr;
      });
      const rows = refined;
      if (rows && leaves(rows) > MAX_LEAVES) {
        cx.problems.push({ severity: 'error', span: e.span, message: `the records in this array have ${leaves(rows)} numeric fields in all, nested ones included (limit ${MAX_LEAVES})` });
        return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
      }
      if (arrays && tooDeep({ of: arrays }, e.span, cx)) return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
      return { t: 'array', expr: { ...e, items }, ...(rows ? { rows } : arrays ? { of: arrays } : first?.r.t === 'string' ? { strings: true } : !items.length ? { empty: true } : !first ? { open: true } : {}) };
    }
    case 'for': {
      const source = resolve(e.source, cx);
      let from: Expr = source.t === 'record' ? { kind: 'num', value: 0, span: e.source.span } : source.expr;
      if (source.t !== 'array' && source.t !== 'unknown') {
        cx.problems.push({ severity: 'error', span: e.source.span, message: `for needs an array after "in", such as [1, 2, 3] or range(1, 10); this is ${source.t === 'record' ? 'a record' : typeName(source)}` });
        from = { kind: 'num', value: 0, span: e.source.span };
      }
      // The name is an element of the source: a number, or a run-time record (#507). It is visible in the filter and the body.
      // `[]` has no elements, so its element is left open: the body type-checks with any fields.
      // An element of an array of arrays is an array (milestone 4c). A source with an error leaves it open too.
      const element: Type = source.t === 'array' ? elementType(arrayType(source)) : 'unknown';
      cx.layers.push({ vars: new Map([[e.name, element]]), runtime: true });
      const filter = e.filter ? numeric(resolve(e.filter, cx), cx) : undefined;
      const body = resolve(e.body, cx);
      cx.layers.pop();
      let value: Expr;
      if (body.t === 'array') {
        // A body that is an array gives an array of arrays (milestone 4c): `for i in range(1, n) do range(1, i)`.
        if (tooDeep({ of: arrayType(body) }, e.span, cx)) return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
        value = body.expr;
      } else if (body.t === 'record') {
        if (leaves(body.shape) > MAX_LEAVES) {
          cx.problems.push({ severity: 'error', span: e.body.span, message: `this record has ${leaves(body.shape)} numeric fields in all, nested ones included (limit ${MAX_LEAVES})` });
          return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
        }
        value = toExpr(body);
      } else value = body.expr;
      // A column of a name with an error: what it holds isn't known, so its readers say nothing more.
      if (body.t === 'unknown' && source.t === 'unknown' && !cx.layers.length) return { t: 'unknown', expr: { ...e, source: from, ...(filter ? { filter } : {}), body: value } };
      return { t: 'array', expr: { ...e, source: from, ...(filter ? { filter } : {}), body: value }, ...(body.t === 'record' ? { rows: body.shape } : body.t === 'array' ? { of: arrayType(body) } : body.t === 'string' ? { strings: true } : {}) };
    }
    case 'loop': {
      // fold/scan (#451) over an array of numbers, records (CALC-NESTED milestone 4a) or arrays
      // (milestone 4c). The state is a number, a record with the same shape at every step
      // (milestone 2, #482), or an array of the same type at every step (milestone 4c).
      const first = resolve(e.init, cx);
      let shape: Shape | undefined;
      let arr: ArrayType | undefined;
      let init: Expr;
      let open = false;
      if (first.t === 'record') {
        if (leaves(first.shape) > MAX_LEAVES) {
          cx.problems.push({ severity: 'error', span: e.init.span, message: `this record has ${leaves(first.shape)} numeric fields in all, nested ones included (limit ${MAX_LEAVES})` });
          return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
        }
        shape = first.shape;
        init = toExpr(first);
      } else if (first.t === 'array') {
        arr = arrayType(first);
        init = first.expr;
      } else if (first.t === 'unknown') {
        // An initial value left open by an error reported elsewhere (or an element of []): the
        // state stays open too, so its uses report nothing more.
        open = true;
        init = first.expr;
      } else init = first.expr;
      const scalar = first.t === 'string' ? 'string' : 'number';
      const like = (): string => (shape ? `a record { ${fieldList(shape)} }` : arr ? arrayTypeName(arr) : `a ${scalar}`);
      const state = (r: Resolved): string | undefined => r.t === 'array' ? `each step of ${e.mode} gives the next state, ${like()}${arr ? ` like the initial value; this is ${arrayTypeName(arrayType(r))}` : '; this is an array'}`
        : r.t === 'record' ? `each step of ${e.mode} gives the next state, ${like()} like the initial value; this is a record { ${fieldList(r.shape)} }`
        : r.t === 'number' || r.t === 'string' ? `each step of ${e.mode} gives the next state, ${like()} like the initial value; this is ${typeName(r)}` : undefined;
      const source = resolve(e.over, cx);
      let from: Expr = source.t === 'record' ? { kind: 'num', value: 0, span: e.over.span } : source.expr;
      if (source.t !== 'array' && source.t !== 'unknown') {
        cx.problems.push({ severity: 'error', span: e.over.span, message: `${e.mode} needs an array after "in", such as [1, 2, 3] or range(1, 10); this is ${source.t === 'record' ? 'a record' : typeName(source)}` });
        from = { kind: 'num', value: 0, span: e.over.span };
      }
      // The element is a number, a run-time record (CALC-NESTED milestone 4a) or an array
      // (milestone 4c), like a `for` element. An element of `[]` is left open, so the body
      // type-checks with any fields, as does one of a source with an error. A record or array state is a run-time value too.
      const element: Type = source.t === 'array' ? elementType(arrayType(source)) : 'unknown';
      // A `[]` in the initial value takes the type a step gives it (milestone 4b), and the body is
      // checked again with that type, until a step gives the state's own type: so `[]` in a state
      // type still means an empty array at every step (milestone 4c).
      const marks = { problems: cx.problems.length, warnings: cx.warnings.length, early: cx.layers.map(l => l.early?.length ?? 0) };
      let step: Resolved;
      for (let tries = 0; ; tries++) {
        cx.layers.push({ vars: new Map<string, Type>([[e.state, open ? 'unknown' : shape ?? arr ?? scalar], [e.name, element]]), runtime: true });
        step = resolve(e.body, cx);
        cx.layers.pop();
        if (open) break;
        const next: Shape | ArrayType | undefined = shape && step.t === 'record' && !sameShape(shape, step.shape) ? refine(shape, step.shape)
          : arr && step.t === 'array' && !sameArray(arr, arrayType(step)) ? refineArray(arr, arrayType(step)) : undefined;
        if (next === undefined || next === (shape ?? arr)) break;
        if (tries >= MAX_REFINES || (cx.refines = (cx.refines ?? 0) + 1) > MAX_ALL_REFINES) {
          cx.problems.push({ severity: 'error', span: e.body.span, message: `each step of ${e.mode} gives the state a new type, ${fieldTypeName(next)}, so it has no single type; give the initial value its full type` });
          return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
        }
        cx.problems.length = marks.problems;
        cx.warnings.length = marks.warnings;
        cx.layers.forEach((l, i) => { if (l.early) l.early.length = marks.early[i]!; });
        if (shape) shape = next as Shape; else arr = next as ArrayType;
      }
      if (open) return { t: 'unknown', expr: { ...e, init, over: from, body: step.t === 'record' ? toExpr(step) : step.expr } };
      let body: Expr;
      if (shape && step.t === 'record') {
        const why = sameShape(shape, step.shape);
        const fields = fieldList(shape) === fieldList(step.shape) ? '' : `: { ${fieldList(shape)} } and this step's { ${fieldList(step.shape)} }`;
        if (why) cx.problems.push({ severity: 'error', span: e.body.span, message: `each step of ${e.mode} gives the next state, a record of the initial value's type${fields}; ${why}` });
        body = toExpr(step);
      } else if (arr && step.t === 'array') {
        if (sameArray(arr, arrayType(step))) cx.problems.push({ severity: 'error', span: e.body.span, message: state(step)! });
        body = step.expr;
      } else if (step.t !== 'unknown' && (shape || arr || step.t !== scalar)) {
        cx.problems.push({ severity: 'error', span: e.body.span, message: state(step)! });
        body = init;
      } else body = step.expr;
      if (arr && e.mode === 'scan' && tooDeep({ of: arr }, e.span, cx)) return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
      // Copying a record state costs a step per field, nested ones included; an array field is shared,
      // one step (memoized per shape). An array state is shared, never copied.
      // An array state of records has its records materialized at each step (#529 review): a cost known only at run time.
      const expr: Expr = { ...e, init, over: from, body, ...(shape ? { stateFields: copies(shape) } : arr && arrayHoldsRecords(arr) ? { stateFields: Infinity } : {}) };
      if (arr) return e.mode === 'scan' ? { t: 'array', expr, of: arr } : toArray(expr, arr);
      if (!shape) return e.mode === 'scan' ? toArray(expr, scalar === 'string' ? 'strings' : 'array') : { t: scalar, expr };
      // A document record's fields are separate definitions that each read this fold: `shared` lets
      // them compute it once per pass (the simplifier's copies keep the same object).
      return e.mode === 'scan' ? { t: 'array', expr, rows: shape } : { t: 'record', shape, form: { k: 'expr', expr: { ...expr, shared: {} } }, span: e.span };
    }
    case 'field': {
      const of = resolve(e.of, cx);
      if (of.t === 'array') {
        const what = describe(e.of);
        const message = of.rows
          ? `${what ? `"${what}"` : 'this'} is an array of records, not a record; read one element, ${what ?? 'rows'}[i].${e.name}, or a column, for r in ${what ?? 'rows'} do r.${e.name}`
          : of.of ? `${what ? `"${what}"` : 'this'} is ${arrayTypeName(arrayType(of))}, not a record, so it has no field "${e.name}"`
          : `${what ? `"${what}"` : 'this'} is an array, not a record, so it has no field "${e.name}"`;
        cx.problems.push({ severity: 'error', span: e.of.span, message });
        return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
      }
      // A name with an error, reported elsewhere: keep the read, so evaluation reaches that error.
      if (of.t === 'unknown') return { t: 'unknown', expr: { ...e, of: of.expr } };
      if (of.t !== 'record') {
        const what = describe(e.of);
        cx.problems.push({ severity: 'error', span: e.of.span, message: `${what ? `"${what}"` : 'this value'} is ${typeName(of)}, not a record, so it has no field "${e.name}"` });
        return { t: 'unknown', expr: of.expr };
      }
      return access(of, e.name, e.nameSpan, e.span, cx);
    }
    case 'index': {
      // `xs[i]` (#406): an element of the array, a number or a run-time record (#507); the index is a number.
      const of = resolve(e.of, cx);
      const index = numeric(resolve(e.index, cx), cx);
      if (of.t === 'array') {
        const at: Expr = { ...e, of: of.expr, index };
        const label = describe(e.of);
        // An element of `[]` (also a record field typed by `[]`, milestone 4b) is left open, as a `for` element of `[]` is.
        if (isEmptyArray(of)) return { t: 'unknown', expr: at };
        const element = elementOf(of, at);
        return element.t === 'record' && label && !label.endsWith(')') ? { ...element, label: `${label}[…]` } : element;
      }
      if (of.t === 'unknown') return { t: 'unknown', expr: { ...e, of: of.expr, index } };
      const what = describe(e.of);
      const message = of.t === 'record'
        ? `${of.label ? `"${of.label}"` : 'this'} is a record, not an array; read it by field, such as .${[...of.shape.keys()][0]}`
        : `${what ? `"${what}"` : 'this value'} is ${typeName(of)}, not an array, so it can't be indexed`;
      cx.problems.push({ severity: 'error', span: e.of.span, message });
      return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
    }
  }
}

/** Where a field of the right side of `with` was written, for messages: its name in a literal, otherwise the whole side. */
function fieldSpan(rec: Expr, field: string): Span {
  return rec.kind === 'record' ? rec.fields.find(f => f.name === field)?.nameSpan ?? rec.span : rec.span;
}

/** Why a field's new type differs from its old one, or undefined. */
function sameType(a: FieldType, b: FieldType): string | undefined {
  if (kindName(a) !== kindName(b)) return `it is ${fieldTypeName(a)}, and the new value is ${fieldTypeName(b)}`;
  if (isShape(a) && isShape(b)) {
    const why = sameShape(a, b);
    return why && `the records { ${fieldList(a)} } and { ${fieldList(b)} } differ: ${why}`;
  }
  // Arrays (milestones 4b, 4c): `[]` fits any; otherwise the same element type.
  if (!isArrayType(a) || !isArrayType(b) || !sameArray(a, b)) return undefined;
  const why = isRows(a) && isRows(b) ? sameShape(a.rows, b.rows) : undefined;
  return why ? `the arrays of records { ${fieldList((a as RowsOf).rows)} } and { ${fieldList((b as RowsOf).rows)} } differ: ${why}` : `it is ${fieldTypeName(a)}, and the new value is ${fieldTypeName(b)}`;
}

/** The expressions of field `name` in every record literal `form` can end in (each branch of an `if`, a block's result). */
function literalFields(form: Form, name: string): Expr[] {
  switch (form.k) {
    case 'lit': {
      const old = form.fields.get(name);
      return !old ? [] : [checked(old)];
    }
    case 'if': return form.values.flatMap(v => literalFields(v, name));
    // The block's locals are in scope for its result: keep their names around each expression,
    // with placeholder values, so the expression is checked where it was written without the
    // locals' own expressions being checked (or reported) a second time.
    case 'block': {
      const defs = form.defs.map(d => ({ ...d, expr: { kind: 'num' as const, value: 0, span: d.span }, scopeOnly: true as const }));
      return literalFields(form.result, name).map(x => ({ kind: 'block' as const, defs, result: x, span: x.span }));
    }
    default: return [];
  }
}

/** Preserve both sides for source checking, but evaluate the side whose type is unknown from an error (#331). */
export function unknownDerive(base: Expr, rec: Expr, baseUnknown: boolean, span: Span): Expr {
  const other = baseUnknown ? rec : base;
  return {
    kind: 'block', span,
    defs: [{ name: `${UNREAD}derive`, nameSpan: other.span, expr: other, span: other.span }],
    result: baseUnknown ? base : rec,
  };
}

/**
 * `base with rec` and `base with new rec` (#323): a literal form that takes each field from the
 * right side if it has it, otherwise from the base. A replaced field of a literal base stays as an
 * unused local, so its names are still checked.
 */
function derive(e: Extract<Expr, { kind: 'with' }>, base: Resolved, rec: Resolved, cx: Context): Resolved {
  const asExpr = (r: Resolved): Expr => (r.t === 'record' ? toExpr(r) : r.expr);
  const fail = (span: Span, message: string): Resolved => {
    cx.problems.push({ severity: 'error', span, message });
    return { t: 'unknown', expr: { kind: 'num', value: 0, span: e.span } };
  };
  const op = e.add ? 'with new' : 'with';
  for (const [side, r] of [[e.base, base], [e.rec, rec]] as const) {
    if (r.t !== 'number' && r.t !== 'string') continue;
    const what = describe(side);
    return fail(side.span, `${what ? `"${what}"` : 'this value'} is ${typeName(r)}, not a record; ${op} needs a record on each side`);
  }
  if (base.t !== 'record' || rec.t !== 'record') return { t: 'unknown', expr: unknownDerive(asExpr(base), asExpr(rec), base.t === 'unknown', e.span) };
  const label = base.label ? `"${base.label}"` : 'the record';
  for (const [name, type] of rec.shape) {
    const old = base.shape.get(name);
    if (e.add) {
      if (old !== undefined) return fail(fieldSpan(e.rec, name), `${label} already has "${name}"; use with to replace it`);
      continue;
    }
    if (old === undefined) {
      const close = [...base.shape.keys()].filter(f => distance(f, name) <= 2).sort((a, b) => distance(a, name) - distance(b, name))[0];
      return fail(fieldSpan(e.rec, name), `${label} has no field "${name}"${close ? `; did you mean "${close}"?` : ';'} Use with new to add a field`);
    }
    const why = sameType(old, type);
    if (why) return fail(fieldSpan(e.rec, name), `with can't change the type of "${name}": ${why}`);
  }
  // The size of a derived record is bounded where it becomes names (`tooManyFields`); reading one
  // field never flattens the others (#332), so a large function result can still be patched and read.
  // A replaced `[]` field takes the new array's type (milestone 4b).
  const shape: Shape = e.add ? new Map([...base.shape, ...rec.shape]) : refine(base.shape, rec.shape);
  const fields = new Map<string, Resolved>();
  for (const [name, type] of shape) {
    const own = rec.shape.get(name);
    fields.set(name, own !== undefined ? project(rec.form, name, own, e.span) : project(base.form, name, type, e.span, base.label));
  }
  if (e.add) for (const name of shape.keys()) if (isUnknown(base.shape, name) || isUnknown(rec.shape, name)) markUnknown(shape, name);
  // A replaced field of a literal base is kept as unused locals around the field that replaced it,
  // so its names are still checked (and reported once), its error stays on that field as with a
  // named base, and it is never evaluated.
  let unread = 0;
  const keep = (name: string, exprs: Expr[]): void => {
    if (!exprs.length) return;
    const defs = exprs.map(expr => ({ name: `${UNREAD}${unread++}`, nameSpan: expr.span, expr, span: expr.span }));
    // A record is flattened into one name per numeric field: wrap only its first, so each name is reported once.
    const wrapFirst = (r: Resolved): Resolved => {
      if (r.t !== 'record') return { ...r, expr: { kind: 'block', defs, result: r.expr, span: r.expr.span } };
      const parts = new Map<string, Resolved>();
      let first = true;
      for (const [field, type] of r.shape) {
        const part = project(r.form, field, type, r.span);
        parts.set(field, first ? wrapFirst(part) : part);
        first = false;
      }
      return { ...r, form: { k: 'lit', fields: parts } };
    };
    fields.set(name, wrapFirst(fields.get(name)!));
  };
  // A base that isn't a literal or a name and whose fields are all replaced is otherwise dropped:
  // keep it whole, once, so its names, scopes and calls are still checked.
  if (!e.add && base.form.k !== 'lit' && base.form.k !== 'ref' && [...base.shape.keys()].every(name => rec.shape.has(name)))
    keep(base.shape.keys().next().value as string, [toExpr(base)]);
  // Otherwise the base's conditions, block locals and calls stay in the fields it still supplies;
  // only the replaced fields of its literals (in any branch) would be dropped.
  else for (const name of rec.shape.keys()) keep(name, literalFields(base.form, name));
  return { t: 'record', shape, form: { k: 'lit', fields }, span: e.span };
}

function resolveBlock(e: Extract<Expr, { kind: 'block' }>, cx: Context): Resolved {
  const declared = new Map<string, Span>();
  for (const d of e.defs) if (!declared.has(d.name)) declared.set(d.name, d.nameSpan);
  const layer: Layer = { vars: new Map(), declared, early: [] };
  cx.layers.push(layer);
  const defs: LocalDefinition[] = [];
  const recordLocals = new Map<string, Span>();
  for (const d of e.defs) {
    layer.current = d.name;
    const r = resolve(d.expr, cx);
    delete layer.current;
    if (r.t === 'record') {
      if (recordLocals.has(d.name) || layer.vars.has(d.name))
        cx.problems.push({ severity: 'error', span: d.nameSpan, message: `"${d.name}" is already defined in this block${lineNote(declared.get(d.name)!, d.nameSpan, cx.lines)}` });
      recordLocals.set(d.name, d.nameSpan);
      if (tooManyFields(d.name, r, cx.problems)) continue;
      for (const [name, expr] of fieldsOf(d.name, r)) defs.push({ name, nameSpan: d.nameSpan, expr, span: d.span, ...(d.binder ? { binder: d.binder } : {}) });
      layer.vars.set(d.name, r.shape);
    } else {
      if (recordLocals.has(d.name))
        cx.problems.push({ severity: 'error', span: d.nameSpan, message: `"${d.name}" is already defined in this block${lineNote(recordLocals.get(d.name)!, d.nameSpan, cx.lines)}` });
      defs.push({ ...d, expr: r.expr });
      if (!layer.vars.has(d.name)) layer.vars.set(d.name, r.t === 'array' ? arrayType(r) : r.t);
    }
  }
  const result = resolve(e.result, cx);
  cx.layers.pop();
  for (const early of layer.early!) {
    if (!isShape(layer.vars.get(early.name) ?? 'number')) continue;
    cx.problems.push({ severity: 'error', span: early.span, message: early.call ? `"${early.name}" is a record here, not a function` : early.self ? `"${early.name}" can't refer to itself`
      : `"${early.name}" is used before its definition in this block${lineNote(declared.get(early.name)!, early.span, cx.lines)}` });
  }
  if (result.t === 'record') return { ...result, form: { k: 'block', defs, result: result.form }, span: e.span };
  // An array keeps its element shape through the block (#507).
  if (result.t === 'array') return toArray({ ...e, defs, result: result.expr }, arrayType(result));
  return { t: result.t, expr: { ...e, defs, result: result.expr } };
}

/**
 * An expression kept only to be checked (names, calls, scope; never evaluated): a number's own
 * expression, or a record as one record expression rather than one per numeric field, so a record
 * with exponentially many fields costs no more than its source (#332).
 */
function checked(r: Resolved): Expr {
  return r.t === 'record' ? toExpr(r) : r.expr;
}

/** A record as a run-time record value (#316), to pass to a function. */
export function toExpr(r: Extract<Resolved, { t: 'record' }>): Expr {
  const go = (form: Form, shape: Shape, span: Span): Expr => {
    switch (form.k) {
      case 'expr': return form.expr;
      case 'ref': return recordFromFields(form.name, shape, span, form.arrays);
      case 'lit': return {
        kind: 'record', span,
        fields: [...form.fields].map(([name, f]) => ({ name, nameSpan: f.t === 'record' ? f.span : f.expr.span, expr: f.t === 'record' ? toExpr(f) : f.expr })),
      };
      case 'if': {
        const args: Expr[] = [];
        form.conds.forEach((c, i) => args.push(c, go(form.values[i]!, shape, span)));
        args.push(go(form.values[form.values.length - 1]!, shape, span));
        return { kind: 'if', args, span };
      }
      case 'block': return { kind: 'block', defs: form.defs, result: go(form.result, shape, span), span };
    }
  };
  return go(r.form, r.shape, r.span);
}

/**
 * Whether a record has too many numeric fields to become one name per field (#316): a function's
 * result can be far larger than any literal, since types can double at every call.
 */
export function tooManyFields(name: string, r: Extract<Resolved, { t: 'record' }>, problems: Diagnostic[]): boolean {
  const n = leaves(r.shape);
  if (n <= MAX_LEAVES) return false;
  problems.push({ severity: 'error', span: r.span, message: `"${name}" would be a record with ${n} numeric fields in all, nested ones included (limit ${MAX_LEAVES}); read only the fields you need` });
  return true;
}

/**
 * Every scalar or array field of a record value, as `[prefix.path, expression, array, string]`, in written
 * order; `array` is the resolved array for an array field (CALC-NESTED milestone 4b).
 */
type ResolvedField = [name: string, expr: Expr, array?: Extract<Resolved, { t: 'array' }> | undefined, scalar?: 'string'];
export function fieldsOf(prefix: string, r: Extract<Resolved, { t: 'record' }>, nested?: [string, Shape][]): ResolvedField[] {
  const out: ResolvedField[] = [];
  const walk = (name: string, rec: Extract<Resolved, { t: 'record' }>): void => {
    for (const [field, type] of rec.shape) {
      const child = project(rec.form, field, type, rec.span, undefined);
      const path = `${name}.${field}`;
      if (child.t === 'record') { nested?.push([path, child.shape]); walk(path, child); }
      else if (child.t === 'array') out.push([path, child.expr, child]);
      else if (type === 'string') out.push([path, child.expr, undefined, 'string']);
      else out.push([path, child.expr]);
    }
  };
  walk(prefix, r);
  return out;
}

/** How many nodes `exprs` have, counting shared subtrees each time; stops past `limit`. */
export function countNodes(exprs: readonly Expr[], limit = MAX_RESOLVED_NODES): number {
  let n = 0;
  const stack: Expr[] = [];
  for (const e of exprs) stack.push(e);
  while (stack.length && n <= limit) {
    const e = stack.pop()!;
    n++;
    switch (e.kind) {
      case 'neg': case 'not': stack.push(e.arg); break;
      case 'bin': case 'coalesce': stack.push(e.left, e.right); break;
      // Pushed one at a time: spreading a very long list into push() can overflow the call stack.
      case 'if': case 'call': for (const a of e.args) stack.push(a); break;
      case 'block': for (const d of e.defs) stack.push(d.expr); stack.push(e.result); break;
      case 'record': for (const f of e.fields) stack.push(f.expr); break;
      case 'field': stack.push(e.of); break;
      case 'with': stack.push(e.base, e.rec); break;
      default: break;
    }
  }
  return n;
}

/**
 * Resolve the records in one statement or binding (#298). `current` is the document name being
 * defined; `sigs` gives the signatures of the functions defined so far (#316).
 */
export function resolveRecords(e: Expr, doc: DocTypes, options: { current?: string; sigs?: Signatures; arrays?: (name: string) => ArrayCell | undefined; scoped?: ReadonlyMap<string, Type>; lengths?: (name: string) => number | undefined; lines?: BlockLines } = {}): { result: Resolved; problems: Diagnostic[]; warnings: Diagnostic[] } {
  const cx: Context = { doc, sigs: options.sigs ?? (() => undefined), layers: [], problems: [], warnings: [], ...(options.current ? { current: options.current } : {}), ...(options.arrays ? { arrays: options.arrays } : {}), ...(options.scoped ? { scoped: options.scoped } : {}), ...(options.lengths ? { lengths: options.lengths } : {}), ...(options.lines ? { lines: options.lines } : {}) };
  const result = resolve(e, cx);
  if (cx.selfRef && result.t === 'record') cx.problems.push({ severity: 'error', span: cx.selfRef, message: `"${options.current}" can't refer to itself` });
  return { result, problems: cx.problems, warnings: cx.warnings };
}

/** The numeric expression of a resolved statement or binding, or a problem if it is a record. */
export function asNumber(r: Resolved, problems: Diagnostic[], message?: string): Expr {
  if (r.t === 'string' || (r.t === 'array' && r.strings)) {
    problems.push({ severity: 'error', span: r.expr.span, message: message ?? `a number is needed here; this is ${typeName(r)}` });
    return { kind: 'num', value: 0, span: r.expr.span };
  }
  if (r.t === 'array') {
    problems.push({ severity: 'error', span: r.expr.span, message: message ?? arrayAsNumber(r.expr, r.rows, r.of) });
    return { kind: 'num', value: 0, span: r.expr.span };
  }
  if (r.t !== 'record') return r.expr;
  problems.push({ severity: 'error', span: r.span, message: message ?? recordAsNumber(r) });
  return { kind: 'num', value: 0, span: r.span };
}
