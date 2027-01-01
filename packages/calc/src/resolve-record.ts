import { describe } from './expr-facts.js';
import { fieldHint } from './field-hint.js';
import { project } from './record-form.js';
import { tooManyLeaves } from './record-limits.js';
import type { Report } from './resolve-report.js';
import { arrayType, typeName, typeOf, unresolved, type Resolve, type Resolved } from './resolved.js';
import { isUnknown, markUnknown } from './shapes.js';
import { arrayTypeName, fieldList } from './type-names.js';
import type { Expr, FieldType } from './types.js';

/** Record literals, and reading one field of a record. */

/** `{ a: expr, … }`: a field holds a number, a string, a record, or an array (CALC-NESTED milestone 4b). */
export function resolveRecord(e: Extract<Expr, { kind: 'record' }>, resolve: Resolve, report: Report): Resolved {
  const fields = new Map<string, Resolved>();
  const shape = new Map<string, FieldType>();
  for (const f of e.fields) {
    const r = resolve(f.expr);
    const type = typeOf(r);
    fields.set(f.name, r);
    shape.set(f.name, type === 'unknown' ? 'number' : type);
    if (type === 'unknown') markUnknown(shape, f.name);
  }
  if (tooManyLeaves(shape, e.span, report.problems)) return unresolved(e.span);
  return { t: 'record', shape, form: { k: 'lit', fields }, span: e.span };
}

/** `of.field`, reporting an unknown field and a value that has no fields. */
export function resolveField(e: Extract<Expr, { kind: 'field' }>, of: Resolved, report: Report): Resolved {
  if (of.t === 'record') {
    const type = of.shape.get(e.name);
    if (type === undefined) return report.fail(e.nameSpan, `${of.label ? `"${of.label}"` : 'the record'} has no field "${e.name}"${fieldHint(of.shape.keys(), e.name)} It has ${fieldList(of.shape)}`, e.span);
    const r = project(of.form, e.name, type, e.span, of.label, true);
    return r.t === 'number' && isUnknown(of.shape, e.name) ? { t: 'unknown', expr: r.expr } : r;
  }
  // A name with an error, reported elsewhere: keep the read, so evaluation reaches that error.
  if (of.t === 'unknown') return { t: 'unknown', expr: { ...e, of: of.expr } };
  const name = describe(e.of);
  if (of.t === 'array') {
    const what = name ? `"${name}"` : 'this', rows = name ?? 'rows';
    return report.fail(e.of.span, of.rows ? `${what} is an array of records, not a record; read one element, ${rows}[i].${e.name}, or a column, for r in ${rows} do r.${e.name}`
      : `${what} is ${of.of ? arrayTypeName(arrayType(of)) : 'an array'}, not a record, so it has no field "${e.name}"`, e.span);
  }
  report.error(e.of.span, `${name ? `"${name}"` : 'this value'} is ${typeName(of)}, not a record, so it has no field "${e.name}"`);
  return { t: 'unknown', expr: of.expr };
}
