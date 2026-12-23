import { arrayType, fieldsOf, isArrayType, isArrays, isRows, sameArray, sameShape, toExpr, type Resolved } from './records.js';
import { constraintType, type WrittenConstraint } from './input-constraints.js';
import { MAX_ARRAY_INPUT_LENGTH, type ArrayCell, type ArrayType, type Diagnostic, type Expr, type FieldType, type Range, type Shape, type Span } from './types.js';

/**
 * Structured defaults share the numeric metadata checker with scalar inputs. Their
 * leaves are simplified in document scope. Only after validation do we reconstruct
 * and freeze the value. A field below an array index never becomes a document name.
 */
type Builder = (numbers: readonly (number | string)[]) => unknown;
export type InputTemplate = {
  type: Shape | ArrayType;
  leaves: [string, Expr][];
  spans: Map<string, Span>;
  text: Set<number>;
  numeric: Map<string, { index: number; range?: Range }>;
  arrays: Map<string, { type: ArrayType; cell: ArrayCell }>;
  nested: Map<string, Shape>;
  definitionCount: number;
  build: Builder;
};

/** An unconstrained empty input keeps the original numeric default, even inside a record. */
function closeEmpty(t: FieldType, seen = new Map<FieldType, FieldType>()): FieldType {
  if (t === 'empty') return 'array';
  if (typeof t === 'string') return t;
  // Calls can share large subshapes even for a default that will be rejected.
  const prior = seen.get(t);
  if (prior !== undefined) return prior;
  const result: FieldType = isRows(t) ? { rows: closeEmpty(t.rows, seen) as Shape }
    : isArrays(t) ? { of: closeEmpty(t.of, seen) as ArrayType }
    : new Map([...t].map(([k, v]) => [k, closeEmpty(v, seen)]));
  seen.set(t, result);
  return result;
}

export function inputTemplate(name: string, result: Extract<Resolved, { t: 'array' | 'record' }>, constraint: WrittenConstraint | undefined, problems: Diagnostic[]): InputTemplate | undefined {
  const inferred = result.t === 'array' ? arrayType(result) : result.shape;
  const declared = constraint && constraintType(constraint);
  const mismatch = declared === undefined ? undefined
    : declared === 'string' ? 'expected a string' : declared === 'number' ? 'expected a number'
    : isArrayType(inferred) ? (isArrayType(declared) ? sameArray(inferred, declared) : 'expected a record')
    : isArrayType(declared) ? 'expected an array' : sameShape(inferred, declared);
  const span = result.t === 'array' ? result.expr.span : result.span;
  if (mismatch !== undefined || declared === 'number' || declared === 'string') {
    problems.push({ severity: 'error', span, message: `the default for "${name}" does not match its constraint: ${mismatch}` });
    return;
  }

  const leaves: InputTemplate['leaves'] = [], spans = new Map<string, Span>();
  const text = new Set<number>();
  const numeric: InputTemplate['numeric'] = new Map(), arrays: InputTemplate['arrays'] = new Map();
  const nested = new Map<string, Shape>();
  const invalid = (at: Span, path: string, why: string): Builder => {
    if (!problems.length) problems.push({ severity: 'error', span: at, message: `the default for "${path}" ${why}` });
    return () => undefined;
  };
  // Keep the existing projection of numeric record fields, including conditional
  // subrecords whose fields individually evaluate to constants.
  const projected = result.t === 'record' ? new Map(fieldsOf(name, result).map(([path, e]) => [path, e])) : undefined;
  const walk = (path: string, expr: Expr, field: FieldType, named: boolean, c?: WrittenConstraint): Builder => {
    spans.set(path, expr.span);
    if (field === 'number' || field === 'string') {
      if (field === 'string') text.add(leaves.length);
      const index = leaves.length;
      leaves.push([path, expr]);
      if (named) numeric.set(path, { index, ...(c?.kind === 'number' && c.range ? { range: c.range } : {}) });
      return numbers => numbers[index];
    }
    if (isArrayType(field)) {
      if (expr.kind !== 'array') return invalid(expr.span, path, 'must be an array literal of constants');
      if (expr.items.length > MAX_ARRAY_INPUT_LENGTH) return invalid(expr.span, path, `can have at most ${MAX_ARRAY_INPUT_LENGTH} members`);
      if (named) arrays.set(path, { type: field, cell: {} });
      const element = isRows(field) ? field.rows : isArrays(field) ? field.of : field === 'strings' ? 'string' : 'number';
      const items = expr.items.map((item, i) => walk(`${path}[${i}]`, item, element, false));
      return numbers => items.map(make => make(numbers));
    }
    if (!named && expr.kind !== 'record') return invalid(expr.span, path, 'must be a record literal of constants');
    if (named && path !== name) nested.set(path, field);
    const values = expr.kind === 'record' ? new Map(expr.fields.map(f => [f.name, f.expr])) : undefined;
    const fields = [...field].map(([key, type]) => {
      const child = `${path}.${key}`;
      const value = (named && projected?.get(child)) || values?.get(key) || expr;
      return [key, walk(child, value, type, named, c?.kind === 'record' ? c.fields.get(key) : undefined)] as const;
    });
    return numbers => Object.fromEntries(fields.map(([key, make]) => [key, make(numbers)]));
  };
  const type = declared ?? closeEmpty(inferred) as Shape | ArrayType;
  const build = walk(name, result.t === 'array' ? result.expr : toExpr(result), type, true, constraint);
  return { type, text, leaves, spans, numeric, arrays, nested, build, definitionCount: numeric.size + (isArrayType(type) ? 0 : arrays.size) };
}
