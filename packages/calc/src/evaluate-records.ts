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
  // Where the types don't know the fields, the base is read first, for its error.
  let inBase = expr.unknown ? fieldTest(base()) : undefined;
  const names = new Set(expr.names ?? rec().names());
  if (inBase) checkFields(expr, inBase, names, cx);
  const has = (name: string): boolean => names.has(name) || (inBase ??= fieldTest(base()))(name);
  return {
    // One side is asked, never both: a chain such as `u = t with t; w = u with u` would double the work at each level.
    cell: name => (names.has(name) ? rec() : base()).cell(name),
    // `with` replaces fields that the base has too, so a base that was read is asked alone: a long chain is quick to go through.
    has: expr.add ? has : inBase ?? (name => (inBase ?? has)(name)),
    // The fields are known from the types unless the base is an open parameter: then ask the base.
    names: () => {
      if (expr.all) return [...expr.all];
      const all = base().names();
      // `with` gives the base no other field, and `with new` only others: the types or `checkFields` made sure.
      if (expr.add) for (const name of names) all.push(name);
      return all;
    },
  };
}

/** Tells whether `r` has a field. */
const fieldTest = (r: RecordValue): ((name: string) => boolean) => r.has ?? (name => !!r.cell(name));

/**
 * `names` are the right side's fields: `with` replaces fields of the base, and `with new` adds others. The types check
 * this where they know the fields. Here each name costs a step, as the work depends on the values (§4.10).
 */
function checkFields({ add, rec }: ExprOf<'with'>, inBase: (name: string) => boolean, names: ReadonlySet<string>, cx: Evaluation): void {
  cx.budget.step(names.size);
  for (const name of names) {
    const old = inBase(name);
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
