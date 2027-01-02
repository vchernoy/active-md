import { UNREAD } from './internal-names.js';
import { recordFromFields } from './record-value.js';
import { labelOf, ofType, toArray, type Form, type Resolved, type ResolvedArray, type ResolvedRecord } from './resolved.js';
import { isShape } from './shapes.js';
import type { Expr, FieldType, LocalDefinition, Shape, Span } from './types.js';

/** Takes a record apart: one field of it, every field as a name of its own, or the whole record as one value. */

/** The arguments of an `if`: each condition with its value, then the last value. */
export function branchArgs(conds: readonly Expr[], values: readonly Expr[]): Expr[] {
  const args: Expr[] = [];
  conds.forEach((c, i) => args.push(c, values[i]!));
  args.push(values[values.length - 1]!);
  return args;
}

/**
 * `form.field`, where `type` is that field's type in the form's shape. With `keep`, a literal's
 * other fields stay as unused locals around the result: never evaluated (D2), but still checked
 * for names, calls and scope like any source text.
 */
export function project(form: Form, field: string, type: FieldType, span: Span, label?: string, keep = false): Resolved {
  const sub = label ? `${label}.${field}` : undefined;
  switch (form.k) {
    case 'lit': {
      const chosen = form.fields.get(field)!;
      if (!keep) return chosen;
      const unread = [...form.fields].filter(([name]) => name !== field).map(([, other]) => whole(other));
      return unread.length ? within(unreadLocals(unread), chosen) : chosen;
    }
    case 'ref': {
      const name = `${form.name}.${field}`;
      if (isShape(type)) {
        const own = form.shape.get(field)!;
        if (!isShape(own)) return { t: 'unknown', expr: { kind: 'ref', name, span } };
        return { t: 'record', shape: type, form: { k: 'ref', name, shape: own, ...(form.arrays ? { arrays: form.arrays } : {}) }, span, ...labelOf(name) };
      }
      if (type === 'number' || type === 'string') return { t: type, expr: { kind: 'ref', name, span } };
      // A document record's array field is a document array (milestone 4b), read where it is used.
      const cell = form.arrays?.(name);
      return toArray(cell ? { kind: 'arrayRef', name, cell, span } : { kind: 'ref', name, span }, type);
    }
    case 'if': {
      const values = form.values.map(v => project(v, field, type, span, sub, keep));
      if (isShape(type)) return { t: 'record', shape: type, form: { k: 'if', conds: form.conds, values: values.map(formOf) }, span, ...(sub ? { label: sub } : {}) };
      return ofType(type, { kind: 'if', args: branchArgs(form.conds, values.map(v => (v as { expr: Expr }).expr)), span });
    }
    case 'expr': return ofType(type, { kind: 'field', of: form.expr, name: field, nameSpan: span, span });
    case 'block': return within(form.defs, project(form.result, field, type, span, sub, keep), span);
  }
}

/** The form of a value that stands for a record; one that is unknown because of an error is read at run time, whatever its fields. */
export const formOf = (r: Resolved): Form => (r.t === 'record' ? r.form : { k: 'expr', expr: r.expr });

/** `r` as the result of a block with these locals. */
export function within(defs: LocalDefinition[], r: Resolved, span?: Span): Resolved {
  if (r.t === 'record') return { ...r, form: { k: 'block', defs, result: r.form } };
  return { ...r, expr: { kind: 'block', defs, result: r.expr, span: span ?? r.expr.span } };
}

/** Locals that keep `exprs` for checking only, never evaluated, numbered from `first`. */
export const unreadLocals = (exprs: readonly Expr[], first = 0): LocalDefinition[] =>
  exprs.map((expr, i) => ({ name: `${UNREAD}${first + i}`, nameSpan: expr.span, expr, span: expr.span }));

/** Preserve both sides of a `with` for source checking, but evaluate the side whose type is unknown from an error (#331). */
export function unknownDerive(base: Expr, rec: Expr, baseUnknown: boolean, span: Span): Expr {
  const other = baseUnknown ? rec : base;
  return {
    kind: 'block', span,
    defs: [{ name: `${UNREAD}derive`, nameSpan: other.span, expr: other, span: other.span }],
    result: baseUnknown ? base : rec,
  };
}

/**
 * The whole value as one expression: a number's own expression, or a record as one record
 * expression rather than one per numeric field, so a record with exponentially many fields costs
 * no more than its source (#332).
 */
export function whole(r: Resolved): Expr {
  return r.t === 'record' ? toExpr(r) : r.expr;
}

/** A record as a run-time record value (#316), to pass to a function. */
export function toExpr(r: ResolvedRecord): Expr {
  const go = (form: Form, shape: Shape, span: Span): Expr => {
    switch (form.k) {
      case 'expr': return form.expr;
      case 'ref': return recordFromFields(form.name, form.shape, span, form.arrays);
      case 'lit': return {
        kind: 'record', span,
        fields: [...form.fields].map(([name, f]) => ({ name, nameSpan: f.t === 'record' ? f.span : f.expr.span, expr: whole(f) })),
      };
      case 'if': return { kind: 'if', args: branchArgs(form.conds, form.values.map(v => go(v, shape, span))), span };
      case 'block': return { kind: 'block', defs: form.defs, result: go(form.result, shape, span), span };
    }
  };
  return go(r.form, r.shape, r.span);
}

/**
 * Every scalar or array field of a record value, as `[prefix.path, expression, array, string]`, in written
 * order; `array` is the resolved array for an array field (CALC-NESTED milestone 4b).
 */
type ResolvedField = [name: string, expr: Expr, array?: ResolvedArray | undefined, scalar?: 'string'];
/** `nested` receives the path and shape of every record inside `r`. */
export function fieldsOf(prefix: string, r: ResolvedRecord, nested?: [string, Shape][]): ResolvedField[] {
  const out: ResolvedField[] = [];
  const walk = (name: string, rec: ResolvedRecord): void => {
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

/** The expressions of field `name` in every record literal `form` can end in (each branch of an `if`, a block's result). */
export function literalFields(form: Form, name: string): Expr[] {
  switch (form.k) {
    case 'lit': {
      const old = form.fields.get(name);
      return !old ? [] : [whole(old)];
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
