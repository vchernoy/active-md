/** Records (#316): their fields are evaluated when they are read, where the record was written, and at most once. */
import { failure } from './evaluation-error.js';
import type { Evaluation } from './evaluation.js';
import { inFrame, named, type Frame } from './frames.js';
import type { Expr, ExprOf } from './types.js';
import { isArray, type Cell, type RecordValue, type Value } from './values.js';

export function evalRecord(expr: ExprOf<'record'>, frame: Frame | undefined): RecordValue {
  const fields = named(expr, () => expr.fields.map(f => [f.name, f.expr] as const));
  const cells = new Map<string, Cell>();
  return {
    cell: name => {
      const field = fields.get(name);
      let cell = cells.get(name);
      if (field && !cell) cells.set(name, cell = { expr: field, frame });
      return cell;
    },
    names: () => [...fields.keys()],
  };
}

export function evalWith(expr: ExprOf<'with'>, cx: Evaluation, frame: Frame | undefined): Value {
  // Each side is evaluated only when a field it supplies is read, like every other part of a
  // record (#323). The derived record shares the base's cells, so an unchanged field is
  // evaluated at most once.
  const side = (x: Expr): (() => RecordValue) => {
    let v: RecordValue | undefined;
    return () => {
      if (v) return v;
      let r: Value;
      try { r = cx.evaluate(x, frame); }
      catch (e) { throw inFrame(e, frame); }
      if (typeof r !== 'object' || isArray(r)) throw failure('this is not a record', x.span);
      return (v = r);
    };
  };
  const base = side(expr.base), rec = side(expr.rec);
  const names = expr.names ? new Set(expr.names) : undefined;
  if (expr.unknown) checkFields(expr, base(), names ?? rec().names());
  return {
    cell: name => (names ? (names.has(name) ? rec().cell(name) : base().cell(name)) : rec().cell(name) ?? base().cell(name)),
    // The fields are known from the types unless the base is an open parameter: then ask the base.
    names: () => {
      if (expr.all) return [...expr.all];
      const all = base().names();
      for (const n of names ?? rec().names()) if (!all.includes(n)) all.push(n);
      return all;
    },
  };
}

/** `names` are the right side's fields: `with` replaces fields of `base`, and `with new` adds others. The types check this where they know the fields. */
function checkFields({ add, rec }: ExprOf<'with'>, base: RecordValue, names: Iterable<string>): void {
  for (const name of names) {
    const old = base.cell(name);
    if (add && old) throw failure(`the record already has "${name}"; use with to replace it`, rec.span);
    if (!add && !old) throw failure(`the record has no field "${name}". Use with new to add a field`, rec.span);
  }
}

export function evalField(expr: ExprOf<'field'>, cx: Evaluation, frame: Frame | undefined): Value {
  const of = cx.evaluate(expr.of, frame);
  const field = typeof of !== 'object' || isArray(of) ? undefined : of.cell(expr.name);
  if (!field) throw failure(typeof of !== 'object' ? `this is a ${typeof of === 'string' ? 'string' : 'number'}, not a record, so it has no field "${expr.name}"` : isArray(of) ? `this is an array, not a record, so it has no field "${expr.name}"` : `the record has no field "${expr.name}"`, expr.nameSpan);
  return force(field, cx);
}

/**
 * A field's value, evaluated on first read where the record was written. A field of a function's
 * result may be read after the call returned: an error in it still names that function and call.
 */
export function force(cell: Cell, cx: Evaluation): Value {
  if (cell.failed) throw cell.failed;
  if (cell.value === undefined) {
    try { cell.value = cx.evaluate(cell.expr, cell.frame); }
    catch (e) { throw inFrame(e, cell.frame); }
  }
  return cell.value;
}
