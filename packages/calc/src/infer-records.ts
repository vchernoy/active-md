import { describe } from './expr-facts.js';
import { fieldHint } from './field-hint.js';
import { named } from './infer-operands.js';
import { show, type RecordTerm, type Term, type TypeStore } from './infer-types.js';
import { occurs, shareReasons, unify } from './infer-unify.js';
import type { Inference, Walked } from './inference.js';
import { unknownDerive } from './record-form.js';
import { builtField } from './record-value.js';
import { fieldList } from './type-names.js';
import type { ExprOf, Span } from './types.js';

type With = ExprOf<'with'>;

export function inferRecord(e: ExprOf<'record'>, { walk }: Inference): Walked {
  const fields = new Map<string, Term>();
  const exprs = e.fields.map(f => { const w = walk(f.expr); fields.set(f.name, w.t); return { ...f, expr: w.e }; });
  return { t: { k: 'rec', fields }, e: { ...e, fields: exprs } };
}

/** `r.x`: a field of a record, or one that an open type now needs. */
export function inferField(e: ExprOf<'field'>, { store, walk, fail }: Inference): Walked {
  const of = walk(e.of);
  const t = store.prune(of.t);
  const broken = (span: Span, message: string): Walked => {
    fail(span, message);
    return { t: store.unknown(), e: { kind: 'num', value: 0, span: e.span } };
  };
  let type: Term | undefined;
  if (t.k === 'rec') {
    type = t.fields.get(e.name);
    if (!type) {
      const label = describe(e.of);
      return broken(e.nameSpan, `${label ? `"${label}"` : 'the record'} has no field "${e.name}"${fieldHint(t.fields.keys(), e.name)} It has ${fieldList(new Map([...t.fields.keys()].map(k => [k, 'number' as const])))}`);
    }
  } else if (t.k === 'var') {
    const needs = store.needsOf(t);
    type = needs.get(e.name);
    if (!type) {
      needs.set(e.name, type = store.fresh());
      shareReasons(store, t, type);
    }
  } else if (t.k === 'arr') {
    const rows = describe(e.of) ?? 'rows';
    return broken(e.of.span, store.prune(t.of).k === 'rec'
      ? `${named(e.of)} is an array of records, not a record; read one element, ${rows}[i].${e.name}, or a column, for r in ${rows} do r.${e.name}`
      : `${named(e.of)} is an array, not a record, so it has no field "${e.name}"`);
  } else return broken(e.of.span, `${named(e.of)} is ${show(store, t)}, not a record, so it has no field "${e.name}"`);
  // A field read on a record literal stays a field node, so the parser still checks the other fields' names; the
  // simplifier projects it.
  return { t: type, e: builtField(of.e, e.name) ?? { ...e, of: of.e } };
}

/** `base with rec` and `base with new rec`: a record with some fields of `base` replaced, or with fields added (#323). */
export function inferWith(e: With, cx: Inference): Walked {
  const { store, notes, fail, walk } = cx;
  const base = walk(e.base), rec = walk(e.rec);
  const out: With = { ...e, base: base.e, rec: rec.e };
  const broken = (): Walked => ({ t: store.unknown(), e: out });
  const unknown = (baseUnknown: boolean): Walked => ({ t: store.unknown(), e: unknownDerive(base.e, rec.e, baseUnknown, e.span) });
  const op = e.add ? 'with new' : 'with';
  const r = store.prune(rec.t), b = store.prune(base.t);
  const sides = [[e.rec, r], [e.base, b]] as const;
  const other = sides.find(([, t]) => t.k === 'num' || t.k === 'str') ?? sides.find(([, t]) => t.k === 'arr');
  if (other) {
    const [side, t] = other;
    fail(side.span, `${named(side)} is ${t.k === 'arr' ? 'an array' : show(store, t)}, not a record; ${op} needs a record on each side`);
    return broken();
  }
  if (store.isLoose(r) || store.isLoose(b)) return unknown(store.isLoose(b));
  if (r.k !== 'rec') {
    if (isErrorsPart(store, r)) return unknown(false);
    fail(e.rec.span, `${op} needs all the fields of ${named(e.rec)} to be known here`);
    return broken();
  }
  if (e.add && isErrorsPart(store, b)) return unknown(true);
  out.names = [...r.fields.keys()];
  notes.derives(out, b);
  const t = e.add ? extended(e, b, r, cx) : replaced(e, base.t, r, cx);
  return t ? { t, e: out } : broken();
}

/**
 * Whether `t` is open only because of an error, as a part of a value with one is (#949). That error is reported, and it
 * is why the fields of `t` aren't known. A type that is a parameter's too would still depend on the call without it.
 */
const isErrorsPart = (store: TypeStore, t: Term): boolean => store.isOpenFor('error', t) && !store.isOpenFor('parameter', t);

/** Where the field `name` of a derived record is written. */
const writtenAt = (e: With, name: string): Span => (e.rec.kind === 'record' ? e.rec.fields.find(f => f.name === name)?.nameSpan ?? e.rec.span : e.rec.span);
/** The record that a derived one is made from, as a message names it. */
const baseName = (e: With): string => { const d = describe(e.base); return d ? `"${d}"` : 'the record'; };

/** The type of `base with new rec`, or undefined after an error. */
function extended(e: With, base: Term, rec: RecordTerm, { fail }: Inference): Term | undefined {
  if (base.k !== 'rec') {
    fail(e.base.span, `with new needs all the fields of ${named(e.base)} to be known here; it is a parameter, or comes from one, whose other fields depend on the call`);
    return undefined;
  }
  for (const name of rec.fields.keys())
    if (base.fields.has(name)) { fail(writtenAt(e, name), `${baseName(e)} already has "${name}"; use with to replace it`); return undefined; }
  return { k: 'rec', fields: new Map([...base.fields, ...rec.fields]) };
}

/** The type of `base with rec`, or undefined after an error: the base's, so extra fields of a parameter pass through (#323). */
function replaced(e: With, base: Term, rec: RecordTerm, { store, fail }: Inference): Term | undefined {
  const b = store.prune(base);
  for (const [name, t] of rec.fields) {
    let old: Term | undefined;
    if (b.k === 'rec') {
      old = b.fields.get(name);
      if (!old) { fail(writtenAt(e, name), `${baseName(e)} has no field "${name}"${fieldHint(b.fields.keys(), name)} Use with new to add a field`); return undefined; }
    } else if (b.k === 'var') {
      const needs = store.needsOf(b);
      old = needs.get(name);
      if (!old) {
        // `r with { x: r }` would need a record whose field holds the whole record.
        if (occurs(store, b.id, t)) { fail(writtenAt(e, name), `"${name}" can't be set to a value that contains the record itself`); return undefined; }
        shareReasons(store, b, t);
        needs.set(name, t);
        continue;
      }
    }
    const why = old && unify(store, old, t);
    if (why) { fail(writtenAt(e, name), `with can't change the type of "${name}": the new value ${why}`); return undefined; }
  }
  return base;
}
