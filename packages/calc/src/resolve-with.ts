import { describe } from './expr-facts.js';
import { fieldHint } from './field-hint.js';
import { literalFields, project, toExpr, unreadLocals, whole, within } from './record-form.js';
import type { Report } from './resolve-report.js';
import { typeName, type Resolved, type ResolvedRecord } from './resolved.js';
import { refineType, sameShape, whyDifferent } from './shape-match.js';
import { copyUnknown, holdsUnknown, isRows, isShape, isUnknown } from './shapes.js';
import { fieldList, fieldTypeName, kindName } from './type-names.js';
import type { Expr, FieldType, LocalDefinition, Shape, Span } from './types.js';

type With = Extract<Expr, { kind: 'with' }>;

/**
 * `base with rec` and `base with new rec` (#323): a literal form that takes each field from the
 * right side if it has it, otherwise from the base. A replaced field of a literal base stays as an
 * unused local, so its names are still checked.
 */
export function resolveWith(e: With, base: Resolved, rec: Resolved, report: Report): Resolved {
  const array = base.t === 'array' ? base : rec.t === 'array' ? rec : undefined;
  if (array) return report.fail(array.expr.span, 'with works on records; this is an array', e.span);
  for (const [side, r] of [[e.base, base], [e.rec, rec]] as const) {
    if (r.t !== 'number' && r.t !== 'string') continue;
    const what = describe(side);
    return report.fail(side.span, `${what ? `"${what}"` : 'this value'} is ${typeName(r)}, not a record; ${e.add ? 'with new' : 'with'} needs a record on each side`, e.span);
  }
  if (base.t !== 'record' || rec.t !== 'record') {
    const names = rec.t === 'record' ? { names: [...rec.shape.keys()] } : {};
    return { t: 'unknown', expr: { ...e, ...names, base: whole(base), rec: whole(rec), unknown: true } };
  }
  for (const name of rec.shape.keys()) {
    const problem = replacementProblem(e, base, rec.shape, name);
    if (problem) return report.fail(fieldSpan(e.rec, name), problem, e.span);
  }
  const shape = e.add ? withNew(base.shape, rec.shape) : replaced(base.shape, rec.shape);
  const fields = new Map<string, Resolved>();
  // The size of a derived record is bounded where it becomes names (`tooManyFields`); reading one
  // field never flattens the others (#332), so a large function result can still be patched and read.
  // A replaced `[]` field takes the new array's type (milestone 4b).
  for (const [name, type] of shape) {
    const own = rec.shape.get(name);
    fields.set(name, own !== undefined ? project(rec.form, name, own, e.span) : project(base.form, name, type, e.span, base.label));
  }
  // What was replaced is kept as unused locals around the field that replaced it, so its names are still checked (and
  // reported once), its error stays on that field as with a named base, and it is never evaluated.
  let kept = 0;
  for (const [name, exprs] of replacedParts(e, base, rec)) {
    if (exprs.length) fields.set(name, aroundFirst(unreadLocals(exprs, kept), fields.get(name)!));
    kept += exprs.length;
  }
  return { t: 'record', shape, form: { k: 'lit', fields }, span: e.span };
}

/** Why the field `name` of the right side, `rec`, can't be given to `base`, or undefined. */
function replacementProblem(e: With, base: ResolvedRecord, rec: Shape, name: string): string | undefined {
  const label = base.label ? `"${base.label}"` : 'the record';
  const old = base.shape.get(name);
  if (e.add) return old === undefined ? undefined : `${label} already has "${name}"; use with to replace it`;
  if (old === undefined) return `${label} has no field "${name}"${fieldHint(base.shape.keys(), name)} Use with new to add a field`;
  // The type of a field that reads a name with an error isn't known.
  const why = isUnknown(base.shape, name) || isUnknown(rec, name) ? undefined : whyChanged(old, rec.get(name)!);
  return why && `with can't change the type of "${name}": ${why}`;
}

/** Why a field's new type differs from its old one, or undefined. */
function whyChanged(a: FieldType, b: FieldType): string | undefined {
  if (kindName(a) === kindName(b)) {
    const why = whyDifferent(a, b);
    if (!why) return undefined;
    if (isShape(a) && isShape(b)) return `the records { ${fieldList(a)} } and { ${fieldList(b)} } differ: ${why}`;
    if (isRows(a) && isRows(b)) return `the arrays of records { ${fieldList(a.rows)} } and { ${fieldList(b.rows)} } differ: ${sameShape(a.rows, b.rows)}`;
  }
  return `it is ${fieldTypeName(a)}, and the new value is ${fieldTypeName(b)}`;
}

/** Where a field of the right side of `with` was written, for messages: its name in a literal, otherwise the whole side. */
function fieldSpan(rec: Expr, field: string): Span {
  return rec.kind === 'record' ? rec.fields.find(f => f.name === field)?.nameSpan ?? rec.span : rec.span;
}

/**
 * The fields of `base`, those of `rec` with the types they have there; a `[]` in it takes the type of what it replaces.
 * A field that is partly unknown stays so: its value has no parts for what the base knows.
 */
function replaced(base: Shape, rec: Shape): Shape {
  const shape = new Map(base);
  for (const [name, type] of rec) shape.set(name, holdsUnknown(type) ? type : refineType(type, base.get(name)!));
  copyUnknown(base, shape, name => !rec.has(name));
  copyUnknown(rec, shape);
  return shape;
}

/** The fields of both records, with what is unknown in either. */
function withNew(base: Shape, rec: Shape): Shape {
  const shape = new Map([...base, ...rec]);
  copyUnknown(base, shape);
  copyUnknown(rec, shape);
  return shape;
}

/** What the replaced fields of `base` held that nothing else keeps, by the name of the field to keep it in. */
function replacedParts(e: With, base: ResolvedRecord, rec: ResolvedRecord): [name: string, exprs: Expr[]][] {
  const names = [...base.shape.keys()];
  // A base that isn't a literal or a name and whose fields are all replaced is otherwise dropped:
  // keep it whole, once, so its names, scopes and calls are still checked.
  if (!e.add && base.form.k !== 'lit' && base.form.k !== 'ref' && names.every(name => rec.shape.has(name))) return [[names[0]!, [toExpr(base)]]];
  // Otherwise the base's conditions, block locals and calls stay in the fields it still supplies;
  // only the replaced fields of its literals (in any branch) would be dropped.
  return [...rec.shape.keys()].map(name => [name, literalFields(base.form, name)]);
}

/**
 * `r` with `defs` around its first value: a record is flattened into one name per numeric field, so only its first is
 * wrapped and each name in `defs` is reported once.
 */
function aroundFirst(defs: LocalDefinition[], r: Resolved): Resolved {
  if (r.t !== 'record') return within(defs, r);
  const parts = new Map<string, Resolved>();
  for (const [field, type] of r.shape) {
    const part = project(r.form, field, type, r.span);
    parts.set(field, parts.size ? part : aroundFirst(defs, part));
  }
  return { ...r, form: { k: 'lit', fields: parts } };
}
