/** A document record as a value, so a function's body can pass it on or return it (#316). */
import { isArrayType } from './records.js';
import type { ArrayCell, Expr, FieldType, Shape, Span } from './types.js';

/** Record expressions built by `recordFromFields`. */
const built = new WeakSet<Expr>();

/**
 * A record value built from a document record's numeric fields (`acct.balance`, …), for use at run time.
 * `arrays`: the cells of document arrays, for a document record: an array field (`b.rates`,
 * CALC-NESTED milestone 4b) is read as that document array. A block local's array field is a local.
 */
export function recordFromFields(name: string, shape: Shape, span: Span, arrays?: (name: string) => ArrayCell | undefined): Expr {
  const fieldExpr = (path: string, t: FieldType): Expr => {
    if (t instanceof Map) return recordFromFields(path, t, span, arrays);
    const cell = isArrayType(t) ? arrays?.(path) : undefined;
    return cell ? { kind: 'arrayRef', name: path, cell, span } : { kind: 'ref', name: path, span };
  };
  const e: Expr = {
    kind: 'record', span,
    fields: [...shape].map(([field, t]) => ({ name: field, nameSpan: span, expr: fieldExpr(`${name}.${field}`, t) })),
  };
  built.add(e);
  return e;
}

/**
 * What `of.name` reads when `of` is a record built here: the field's own name (`acct.balance`), so a read never copies
 * the whole record. Undefined for any other expression.
 */
export function builtField(of: Expr, name: string): Expr | undefined {
  return built.has(of) && of.kind === 'record' ? of.fields.find(f => f.name === name)!.expr : undefined;
}
