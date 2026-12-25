import { moduleArguments } from './module-arguments.js';
import { arrayFunction, builtin, constant, takes } from './builtins.js';
import { formatProblem, joinProblem, PLUS_STRING } from './text.js';
import { describe, distance, endsInNone, fieldList, onlyNumbers, unknownDerive, isRows, isArrayType, isUnknown, markUnknown, type DocTypes, type Type } from './records.js';
import type { ArrayCell, ArraysOf, ArrayType, Diagnostic, Expr, FieldType, LocalDefinition, Shape, SigType, Signature, Span } from './types.js';

/**
 * Types for user functions (#316, records phase 2): Hindley–Milner-style inference over the closed
 * set of Calc constraints.
 *
 * Each parameter starts as a fresh type variable. The body adds constraints: operators and
 * built-ins need numbers, a field access needs a record with that field, the branches of an `if`
 * must have the same type, and a call to an earlier function must fit that function's signature.
 * A variable's `needs` are the fields read from it, so a function accepts any record that has at
 * least those fields (open requirements), while every record value has an exact shape.
 *
 * The result is a signature, checked at each call with fresh copies of its variables. Checking
 * never depends on the simplifier or its specialisation cap: it runs once per function and once
 * per call.
 */

/** At most this many levels of nested records in an inferred type. */
export const MAX_TYPE_DEPTH = 64;
/** At most this many distinct parts (records, fields' types, variables) in a function's signature. */
export const MAX_TYPE_PARTS = 2000;
/**
 * A type grew past the limits. Types can double at every call (`fn d(r) { { a: r, b: r } }`
 * applied to itself), so every pass over a type is bounded by depth and the signature by size.
 */
class TooLarge extends Error {}
const tooLarge = (): never => { throw new TooLarge(); };
const LIMIT_MESSAGE = `records nested more than ${MAX_TYPE_DEPTH} levels deep or more than ${MAX_TYPE_PARTS} parts`;

/** `arr`: an array (#406) of elements of type `of`: numbers, records (#507) or arrays (CALC-NESTED milestone 4c). */
type T = { k: 'str' } | { k: 'num' } | { k: 'arr'; of: T } | { k: 'rec'; fields: Map<string, T> } | { k: 'var'; id: number };
const STR: T = { k: 'str' };
const NUM: T = { k: 'num' };
/** An array of numbers. */
const ARR: T = { k: 'arr', of: NUM };

class Store {
  private next = 0;
  readonly bound = new Map<number, T>();
  readonly needs = new Map<number, Map<string, T>>();
  /** Variables that stand for a type left open by an error reported elsewhere: they report nothing more. */
  readonly loose = new Set<number>();
  fresh(): T { return { k: 'var', id: this.next++ }; }
  unknown(): T { const v = this.fresh() as Extract<T, { k: 'var' }>; this.loose.add(v.id); return v; }
  isLoose(t: T): boolean { const p = this.prune(t); return p.k === 'var' && this.loose.has(p.id); }
  prune(t: T): T {
    while (t.k === 'var') {
      const b = this.bound.get(t.id);
      if (!b) return t;
      t = b;
    }
    return t;
  }
  needsOf(t: Extract<T, { k: 'var' }>): Map<string, T> {
    let n = this.needs.get(t.id);
    if (!n) this.needs.set(t.id, n = new Map());
    return n;
  }
}

/** How a type reads in a message. */
function show(store: Store, t: T): string {
  t = store.prune(t);
  if (t.k === 'str') return 'a string';
  if (t.k === 'num') return 'a number';
  if (t.k === 'arr') {
    const of = store.prune(t.of);
    if (of.k === 'rec') return `an array of records { ${[...of.fields.keys()].join(', ')} }`;
    if (of.k === 'str') return 'an array of strings';
    if (of.k === 'arr') return 'an array of arrays';
    const needs = of.k === 'var' ? [...(store.needs.get(of.id)?.keys() ?? [])] : [];
    return needs.length ? `an array of records with ${needs.map(n => `"${n}"`).join(', ')}` : 'an array';
  }
  if (t.k === 'rec') return `a record { ${[...t.fields.keys()].join(', ')} }`;
  const needs = [...(store.needs.get(t.id)?.keys() ?? [])];
  return needs.length ? `a record with ${needs.map(n => `"${n}"`).join(', ')}` : 'any value';
}

/** Whether variable `id` occurs in `t`, including the fields other variables need. Iterative: types can be deep. */
function occurs(store: Store, id: number, t: T): boolean {
  const seen = new Set<T>();
  const stack = [t];
  while (stack.length) {
    const u = store.prune(stack.pop()!);
    if (seen.has(u)) continue;
    seen.add(u);
    if (u.k === 'var') {
      if (u.id === id) return true;
      stack.push(...(store.needs.get(u.id)?.values() ?? []));
    } else if (u.k === 'rec') stack.push(...u.fields.values());
    else if (u.k === 'arr') stack.push(u.of);
  }
  return false;
}

/**
 * Make `actual` fit `expected`. Returns why it can't, phrased about `actual` ("has no field "x"",
 * "is a number, but a record { a } is needed"), or undefined. Shared subtrees are compared once.
 */
function unify(store: Store, expected: T, actual: T, seen = new Set<string>(), depth = 0): string | undefined {
  if (depth > MAX_TYPE_DEPTH) tooLarge();
  const e = store.prune(expected), a = store.prune(actual);
  if (e === a) return undefined;
  if (e.k === 'var' && a.k === 'var' && e.id === a.id) return undefined;
  if (e.k === 'var') return bind(store, e, a, false, seen, depth);
  if (a.k === 'var') return bind(store, a, e, true, seen, depth);
  if ((e.k === 'num' || e.k === 'str') && a.k === e.k) return undefined;
  if (e.k === 'arr' && a.k === 'arr') {
    const ek = store.prune(e.of).k, ak = store.prune(a.of).k;
    const why = unify(store, e.of, a.of, seen, depth + 1);
    if (!why) return undefined;
    // Numbers against records needs no more detail; records with other fields say which (#507).
    const arrays = (t: T, k: T['k']): string => (k === 'num' ? 'an array of numbers' : show(store, t));
    return `is ${arrays(a, ak)}, but ${arrays(e, ek)} is needed${ek === ak ? `: an element ${why}` : ''}`;
  }
  if (e.k !== a.k) return `is ${show(store, a)}, but ${show(store, e)} is needed`;
  const er = e as Extract<T, { k: 'rec' }>, ar = a as Extract<T, { k: 'rec' }>;
  const key = `${idOf(er)}:${idOf(ar)}`;
  if (seen.has(key)) return undefined;
  seen.add(key);
  for (const name of er.fields.keys()) if (!ar.fields.has(name)) return `has no field "${name}"`;
  for (const name of ar.fields.keys()) if (!er.fields.has(name)) return `has a field "${name}" that ${show(store, er)} doesn't have`;
  for (const [name, t] of er.fields) {
    const why = unify(store, t, ar.fields.get(name)!, seen, depth + 1);
    if (why) return `has a field "${name}" that ${why}`;
  }
  return undefined;
}
const ids = new WeakMap<object, number>();
let nextId = 0;
function idOf(o: object): number {
  let id = ids.get(o);
  if (id === undefined) ids.set(o, id = nextId++);
  return id;
}

/** Bind variable `v` to `t`. `flipped`: `v` is the actual side, so messages are about `t`'s requirement. */
function bind(store: Store, v: Extract<T, { k: 'var' }>, t: T, flipped: boolean, seen: Set<string>, depth: number): string | undefined {
  const needs = store.needs.get(v.id);
  if (occurs(store, v.id, t)) return 'would have to contain itself';
  if (t.k === 'num' || t.k === 'str' || t.k === 'arr') {
    if (needs?.size) return flipped ? `is used as ${show(store, v)}, but ${show(store, t)} is needed` : `is ${show(store, t)}, but ${show(store, v)} is needed`;
    store.bound.set(v.id, t);
    return undefined;
  }
  if (t.k === 'rec') {
    for (const [name, need] of needs ?? []) {
      const field = t.fields.get(name);
      if (!field) return flipped ? `is used with a field "${name}" that ${show(store, t)} doesn't have` : `has no field "${name}"`;
      const why = flipped ? unify(store, field, need, seen, depth + 1) : unify(store, need, field, seen, depth + 1);
      if (why) return `has a field "${name}" that ${why}`;
    }
    store.bound.set(v.id, t);
    return undefined;
  }
  // Two variables: the target takes over the fields both need. A field that would contain the
  // merged variable itself (`same(r, r)` with `fn same(x, y) { if(1, x, y.a) }`) has no finite type.
  store.bound.set(v.id, t);
  const target = store.needsOf(t);
  for (const [name, need] of needs ?? []) {
    if (occurs(store, t.id, need)) return `would need a field "${name}" that contains the record itself`;
    const have = target.get(name);
    if (!have) { target.set(name, need); continue; }
    const why = unify(store, have, need, seen, depth + 1);
    if (why) return `has a field "${name}" that ${why}`;
  }
  return undefined;
}

/** A store type as a signature type, with variables numbered from 0 in order of appearance. */
function toSig(store: Store, t: T, ids = new Map<number, number>(), memo = new Map<T, SigType>(), depth = 0): SigType {
  if (depth > MAX_TYPE_DEPTH || memo.size > MAX_TYPE_PARTS) tooLarge();
  t = store.prune(t);
  const done = memo.get(t);
  if (done) return done;
  if (t.k === 'num' || t.k === 'str') return t;
  if (t.k === 'arr') return { k: 'arr', of: toSig(store, t.of, ids, memo, depth + 1) };
  if (t.k === 'rec') {
    const fields = new Map<string, SigType>();
    const out: SigType = { k: 'rec', fields };
    memo.set(t, out);
    for (const [name, f] of t.fields) fields.set(name, toSig(store, f, ids, memo, depth + 1));
    return out;
  }
  let id = ids.get(t.id);
  if (id === undefined) ids.set(t.id, id = ids.size);
  const needs = new Map<string, SigType>();
  const out: SigType = { k: 'var', id, needs };
  memo.set(t, out);
  for (const [name, n] of store.needs.get(t.id) ?? []) needs.set(name, toSig(store, n, ids, memo, depth + 1));
  return out;
}

/** Fresh copies of a signature's variables in `store`. */
function instantiate(store: Store, sig: Signature): { params: T[]; result: T; vars: Map<number, T> } {
  const vars = new Map<number, T>();
  const memo = new Map<SigType, T>();
  const go = (s: SigType): T => {
    const done = memo.get(s);
    if (done) return done;
    if (s.k === 'str') return STR;
    if (s.k === 'num') return NUM;
    if (s.k === 'arr') return { k: 'arr', of: go(s.of) };
    if (s.k === 'rec') {
      const fields = new Map<string, T>();
      const out: T = { k: 'rec', fields };
      memo.set(s, out);
      for (const [name, f] of s.fields) fields.set(name, go(f));
      return out;
    }
    let v = vars.get(s.id);
    if (!v) {
      vars.set(s.id, v = store.fresh());
      memo.set(s, v);
      const needs = store.needsOf(v as Extract<T, { k: 'var' }>);
      for (const [name, n] of s.needs) needs.set(name, go(n));
    }
    return v;
  };
  return { params: sig.params.map(go), result: go(sig.result), vars };
}

/**
 * What a call must still satisfy once its arguments are unified (#507): a variable passed alone to
 * min/max holds numbers if it is an array. (A variable that becomes an array element may be an
 * array since CALC-NESTED milestone 4c, so `sig.elements` is no longer checked.)
 * Returns a message per failure, with the argument it came from when one carries it.
 */
function callConstraints(store: Store, fn: string, sig: Signature, inst: { params: T[]; vars: Map<number, T> }): { index?: number; message: string }[] {
  const out: { index?: number; message: string }[] = [];
  const indexOf = (t: T): number | undefined => { const p = store.prune(t); const i = inst.params.findIndex(q => store.prune(q) === p); return i >= 0 ? i : undefined; };
  for (const id of sig.numbers ?? []) {
    const v = inst.vars.get(id);
    const p = v && store.prune(v);
    if (p?.k === 'str') {
      const index = indexOf(v!);
      out.push({ ...(index !== undefined ? { index } : {}), message: `${fn} takes min or max of this value, so a string is invalid` });
    }
    if (!p || p.k !== 'arr') continue;
    const of = store.prune(p.of);
    const index = indexOf(v!);
    if (of.k === 'rec') out.push({ ...(index !== undefined ? { index } : {}), message: `${fn} takes min or max of this array, which holds records { ${[...of.fields.keys()].join(', ')} }; pass a column, such as for r in … do r.${of.fields.keys().next().value as string}` });
    else {
      // An element still open may need fields (it is read as a record elsewhere): then it can't be a number.
      const why = unify(store, NUM, p.of);
      if (why) out.push({ ...(index !== undefined ? { index } : {}), message: `${fn} takes min or max of this array, so its elements must be numbers: an element ${why}` });
    }
  }
  return out;
}

/** A resolver shape as a store type; a field left open by an error elsewhere is a fresh variable. */
function fromShape(store: Store, shape: Shape, memo = new Map<Shape, T>(), depth = 0): T {
  if (depth > MAX_TYPE_DEPTH) tooLarge();
  const done = memo.get(shape);
  if (done) return done;
  const fields = new Map<string, T>();
  const out: T = { k: 'rec', fields };
  memo.set(shape, out);
  // An array field (CALC-NESTED milestone 4b) is an array of numbers, of records, of arrays (4c), or of an open type (`[]`).
  for (const [name, t] of shape) fields.set(name, isUnknown(shape, name) ? store.unknown() : t === 'string' ? STR : t === 'number' ? NUM : isArrayType(t) ? fromArray(store, t, memo, depth + 1) : fromShape(store, t, memo, depth + 1));
  return out;
}
/** A resolver array type as a store type: `[]` (at any level) has a fresh element type. */
function fromArray(store: Store, t: ArrayType, memo = new Map<Shape, T>(), depth = 0): T {
  if (depth > MAX_TYPE_DEPTH) tooLarge();
  if (t === 'strings') return { k: 'arr', of: STR };
  if (t === 'array') return ARR;
  if (t === 'empty') return { k: 'arr', of: store.fresh() };
  if (isRows(t)) return { k: 'arr', of: fromShape(store, t.rows, memo, depth + 1) };
  return { k: 'arr', of: fromArray(store, (t as ArraysOf).of, memo, depth + 1) };
}
function fromType(store: Store, t: Type): T {
  return t === 'string' ? STR : t === 'number' ? NUM : t === 'unknown' ? store.unknown() : isArrayType(t) ? fromArray(store, t) : fromShape(store, t as Shape);
}

/**
 * A store type as a resolver type: a number, an exact shape, or unknown if it is still open. A
 * type stays open only because of an error elsewhere (a name or function with an error). An open
 * field keeps its record's shape: it is marked unknown, so reading it reports nothing more and
 * evaluation reaches that error.
 */
function toType(store: Store, t: T, memo = new Map<T, Type>(), depth = 0): Type {
  if (depth > MAX_TYPE_DEPTH) tooLarge();
  t = store.prune(t);
  const done = memo.get(t);
  if (done) return done;
  if (t.k === 'str') return 'string';
  if (t.k === 'num') return 'number';
  if (t.k === 'arr') {
    // Keep an unresolved empty element type across the resolver boundary (#512).
    const of = store.prune(t.of);
    // An open element that needs fields (from `[]`) is a record whose shape the call doesn't fix: an
    // array of records with those fields, each marked unknown, so reading one reports nothing more.
    if (of.k === 'var' && store.needs.get(of.id)?.size) {
      const shape = new Map<string, FieldType>();
      for (const [name, need] of store.needs.get(of.id)!) {
        const ft = toType(store, need, memo, depth + 1);
        if (ft !== 'number' && ft !== 'unknown') shape.set(name, ft);
        else { shape.set(name, 'number'); markUnknown(shape, name); }
      }
      return { rows: shape };
    }
    // An array of arrays (CALC-NESTED milestone 4c) keeps its element array type.
    if (of.k === 'arr') { const inner = toType(store, of, memo, depth + 1); return isArrayType(inner) ? { of: inner } : 'unknown'; }
    if (of.k === 'str') return 'strings';
    if (of.k !== 'rec') return of.k === 'var' ? 'empty' : 'array';
    const rows = toType(store, of, memo, depth + 1);
    return typeof rows === 'object' && rows instanceof Map ? { rows } : 'unknown';
  }
  if (t.k === 'var') return 'unknown';
  const fields = new Map<string, FieldType>();
  memo.set(t, fields);
  for (const [name, f] of t.fields) {
    // A field may hold an array (CALC-NESTED milestone 4b); one still open is unknown.
    const ft = toType(store, f, memo, depth + 1);
    if (ft === 'unknown') { fields.set(name, 'number'); markUnknown(fields, name); }
    else fields.set(name, ft);
  }
  return fields;
}

/** The signature of a document function; null for one with an error, whose calls have an unknown type (#675); undefined for any other name. */
export type Signatures = (fn: string) => Signature | null | undefined;

/** The column hint for a reduction of an array of records (#507). */
const columnHint = (fn: string, at: Expr, of: Extract<T, { k: 'rec' }>): string => {
  const d = describe(at);
  return `${fn} needs an array of numbers; ${d ? `"${d}"` : 'this'} is an array of records { ${[...of.fields.keys()].join(', ')} }: use a column, such as ${fn}(for r in ${d ?? '…'} do r.${of.fields.keys().next().value as string})`;
};

/**
 * Check a call to a function with a known signature, given its arguments' resolver types. Returns
 * the call's result type and one message per argument that doesn't fit, at that argument.
 */
export function checkCall(fn: string, sig: Signature, args: readonly Type[], hidden = 0): { result: Type; problems: { index?: number; message: string }[] } {
  const store = new Store();
  const inst = instantiate(store, sig);
  const { params, result } = inst;
  const problems: { index?: number; message: string }[] = [];
  try {
    params.forEach((p, i) => {
      if (i >= args.length) return;
      const arg = args[i]!;
      // `[]` (#507): an array whose element type is still open.
      const why = unify(store, p, arg === 'empty' ? { k: 'arr', of: store.fresh() } : fromType(store, arg));
      if (why) problems.push({ index: i, message: `argument ${i + 1 - hidden} of ${fn} ${why}` });
    });
    if (!problems.length) problems.push(...callConstraints(store, fn, sig, inst));
    return { result: problems.length ? 'unknown' : toType(store, result), problems };
  } catch (e) {
    if (!(e instanceof TooLarge)) throw e;
    return { result: 'unknown', problems: [{ message: `the types in this call to ${fn} are too large (${LIMIT_MESSAGE})` }] };
  }
}

/** Record expressions built by `recordFromFields`: reading a field of one is that field's name. */
const built = new WeakSet<Expr>();

/** A record value built from a document record's numeric fields (`acct.balance`, …), for use at run time. */
/**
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

type Walked = { t: T; e: Expr };

/**
 * Infer a function's signature from its body (#316). Also returns the body rewritten for run time:
 * a document record named in the body becomes a record value built from its numeric fields.
 */
export function inferFunction(name: string, at: Span, params: readonly string[], body: Expr, doc: DocTypes, sigs: Signatures, arrays?: (name: string) => ArrayCell | undefined, declaredParams: readonly Type[] = []):
  { signature?: Signature; body: Expr; problems: Diagnostic[] } {
  const store = new Store();
  const problems: Diagnostic[] = [];
  /** Names in scope: a type, or null for a block local not defined yet (the parser reports its use). */
  const scopes: Map<string, T | null>[] = [new Map()];
  const fail = (span: Span, message: string): void => { problems.push({ severity: 'error', span, message }); };
  const what = (e: Expr): string => { const d = describe(e); return d ? `"${d}"` : 'this value'; };
  const number = (w: Walked, at: Expr, arrayMessage?: string): Expr => {
    if (store.prune(w.t).k === 'arr') {
      const d = describe(at);
      fail(at.span, arrayMessage ?? (d ? `"${d}" is an array; use sum(${d}), len(${d}), mean(${d}), min(${d}) or max(${d}) to get a number from it` : 'this is an array; use sum(…), len(…), mean(…), min(…) or max(…) to get a number from it'));
      return w.e;
    }
    const why = unify(store, NUM, w.t);
    if (why) fail(at.span, `${what(at)} ${why}`);
    return w.e;
  };
  /** An array where one is needed (#406): a for source, an aggregate's argument, an indexed value. Also gives its element type (#507). */
  const array = (w: Walked, at: Expr, need: string): { e: Expr; of: T } => {
    const t = store.prune(w.t);
    if (t.k === 'num' || t.k === 'str') { fail(at.span, `${need}; ${what(at)} is ${show(store, t)}`); return { e: w.e, of: store.unknown() }; }
    if (t.k === 'rec') { fail(at.span, `${need}; ${what(at)} is a record`); return { e: w.e, of: store.unknown() }; }
    if (t.k === 'arr') return { e: w.e, of: t.of };
    const of = store.fresh();
    const why = unify(store, { k: 'arr', of }, w.t);
    if (why) fail(at.span, `${what(at)} ${why}`);
    return { e: w.e, of };
  };
  /** An array of numbers where one is needed (#507): `sum`, `mean`, `all`, `any`, and `min`/`max` of one array; a column hint for records. */
  const numbers = (a: { e: Expr; of: T }, at: Expr, fn: string, message?: string): Expr => {
    const of = store.prune(a.of);
    if (of.k === 'rec') { fail(at.span, message ?? columnHint(fn, at, of)); return a.e; }
    const why = unify(store, NUM, a.of);
    if (why) fail(at.span, `the elements of ${what(at)} must be numbers here: an element ${why}`);
    return a.e;
  };
  /** The states of fold/scan loops (#482), whose copying cost is known once types are. */
  const states: { t: T; node: Extract<Expr, { kind: 'loop' }> }[] = [];
  /** Arguments of min/max of one value whose type is open (#507). */
  const minMax: { t: T; at: Expr; fn: string; call?: true }[] = [];
  const calls: { fn: string; sig: Signature; inst: ReturnType<typeof instantiate>; span: Span; args: Expr[] }[] = [];
  const lookup = (n: string): T | null | undefined => {
    for (let i = scopes.length - 1; i >= 0; i--) { const t = scopes[i]!.get(n); if (t !== undefined) return t; }
    return undefined;
  };
  /** Comparisons in the body; once types are known, a comparison that may be of records gets an unknown cost (#327). */
  const comparisons: { e: Extract<Expr, { kind: 'bin' }>; t: T }[] = [];
  // Membership must see record requirements from the whole body before constraining a parameter.
  const memberships: { e: Extract<Expr, { kind: 'bin' }>; t: T; of: T }[] = [];
  /** Derived records; once types are known, one whose base's fields are known lists all its fields (#328). */
  const derives: { e: Extract<Expr, { kind: 'with' }>; base: T }[] = [];
  const walk = (e: Expr): Walked => {
    switch (e.kind) {
      case 'str': return { t: STR, e };
      case 'num':
      // A missing number is a number (#547): where it can go is checked by the analysis in missing.ts.
      case 'none': return { t: NUM, e };
      case 'coalesce': return { t: NUM, e: { ...e, left: number(walk(e.left), e.left), right: number(walk(e.right), e.right) } };
      case 'ref': {
        const local = lookup(e.name);
        if (local) return { t: local, e };
        if (local === null) return { t: store.unknown(), e };
        const t = doc(e.name);
        if (isArrayType(t)) {
          // A document array is read in document scope, as at the top level (#376, #406).
          const cell = arrays?.(e.name);
          return { t: fromType(store, t), e: cell ? { kind: 'arrayRef', name: e.name, cell, span: e.span } : e };
        }
        if (t !== undefined && typeof t !== 'string') return { t: fromShape(store, t), e: recordFromFields(e.name, t, e.span, arrays) };
        if (t === 'string') return { t: STR, e };
        if (t === 'number' || (t === undefined && constant(e.name) !== undefined)) return { t: NUM, e };
        // A name with an error, or one not defined yet: other checks report it.
        return { t: store.unknown(), e };
      }
      case 'neg':
      case 'not': return { t: NUM, e: { ...e, arg: number(walk(e.arg), e.arg) } };
      case 'bin': {
        const left = walk(e.left), right = walk(e.right);
        // `==` and `!=` compare any two values of the same type, records structurally (#327).
        if (e.op === '==' || e.op === '!=') {
          const why = unify(store, left.t, right.t);
          const none = e.left.kind === 'none' ? { at: e.left, other: right } : e.right.kind === 'none' ? { at: e.right, other: left } : undefined;
          if (why && none) fail(none.at.span, onlyNumbers(show(store, none.other.t)));
          else if (why) fail(e.right.span, `the two sides of ${e.op} must have the same type: the right side ${why}`);
          const out: Extract<Expr, { kind: 'bin' }> = { ...e, left: left.e, right: right.e };
          comparisons.push({ e: out, t: left.t });
          return { t: NUM, e: out };
        }
        // `e in xs` (#423) is `e == x` for each element x: the left side takes the element type,
        // as one side of == takes the other's. A type that can never be it is an error at the `in`.
        if (e.op === 'in') {
          const source = array(right, e.right, 'in needs an array on the right, such as [1, 2, 3]');
          const out: Extract<Expr, { kind: 'bin' }> = { ...e, left: left.e, right: source.e };
          memberships.push({ e: out, t: left.t, of: source.of });
          return { t: NUM, e: out };
        }
        // + with text beside it (#551): say how text is built, once per string.
        const side = (w: Walked, at: Expr): Expr => {
          if (e.op !== '+' || store.prune(w.t).k !== 'str') return number(w, at);
          fail(at.span, PLUS_STRING);
          return w.e;
        };
        return { t: NUM, e: { ...e, left: side(left, e.left), right: side(right, e.right) } };
      }
      case 'if': {
        const walked = e.args.map(walk);
        const args: Expr[] = [];
        let result: T | undefined;
        walked.forEach((w, i) => {
          const isCondition = i % 2 === 0 && i < walked.length - 1;
          if (isCondition) { args.push(number(w, e.args[i]!)); return; }
          args.push(w.e);
          if (!result) { result = w.t; return; }
          const why = unify(store, result, w.t);
          // `none` joins numbers only (#547): the branch that gives it is the one to change.
          const none = why ? e.args.findIndex((a, j) => j <= i && (j % 2 === 1 || j === walked.length - 1) && endsInNone(a)) : -1;
          if (none >= 0) fail(e.args[none]!.span, onlyNumbers(show(store, none === i ? result : w.t)));
          else if (why) fail(e.args[i]!.span, `the branches of if must have the same type: this branch ${why}`);
        });
        return { t: result ?? NUM, e: { ...e, args } };
      }
      // A document array in a function body (#406); its type comes from the reference that made it.
      case 'arrayRef': { const t = doc(e.name); return { t: isArrayType(t) ? fromType(store, t) : ARR, e }; }
      // A left-out element fits the other branches of its if, whatever their type (#396, #507).
      case 'skip': return { t: store.fresh(), e };
      case 'array': {
        // Every element has the same type: numbers, records of one shape (#507) or arrays of one type (milestone 4c).
        const of = store.fresh();
        const typed: { t: T; span: Span }[] = [];
        const items = e.items.map((item, i) => {
          const w = walk(item);
          typed.push({ t: w.t, span: item.span });
          const why = unify(store, of, w.t);
          if (why && endsInNone(item)) fail(item.span, onlyNumbers(show(store, of)));
          else if (why) fail(item.span, `every element of an array has the same type: element ${i + 1} ${why}`);
          return w.e;
        });
        const t: T = { k: 'arr', of };
        return { t, e: { ...e, items } };
      }
      case 'for': {
        const source = array(walk(e.source), e.source, 'for needs an array after "in", such as [1, 2, 3] or range(1, 10)');
        // The name is an element of the source: a number, a record (#507) or an array (milestone 4c).
        scopes.push(new Map([[e.name, source.of]]));
        const filter = e.filter ? number(walk(e.filter), e.filter) : undefined;
        const body = walk(e.body);
        scopes.pop();
        const t: T = { k: 'arr', of: body.t };
        return { t, e: { ...e, source: source.e, ...(filter ? { filter } : {}), body: body.e } };
      }
      case 'loop': {
        // fold/scan (#451): the state is a number, a record (CALC-NESTED milestone 2, #482) or an
        // array (milestone 4c), of the same type at every step.
        const init = walk(e.init);
        const over = array(walk(e.over), e.over, `${e.mode} needs an array after "in", such as [1, 2, 3] or range(1, 10)`);
        // The element is a number, a record (CALC-NESTED milestone 4a) or an array (4c), as for `for`.
        scopes.push(new Map([[e.state, init.t], [e.name, over.of]]));
        const body = walk(e.body);
        scopes.pop();
        const step = `each step of ${e.mode} gives the next state, ${show(store, init.t)} like the initial value`;
        const arrayStep = store.prune(body.t).k === 'arr' && store.prune(init.t).k !== 'arr' && store.prune(init.t).k !== 'var';
        const why = unify(store, init.t, body.t);
        if (why) fail(e.body.span, arrayStep ? `${step}; this is an array` : `${step}; this step ${why}`);
        const node: Extract<Expr, { kind: 'loop' }> = { ...e, init: init.e, over: over.e, body: body.e };
        states.push({ t: init.t, node });
        return { t: e.mode === 'scan' ? { k: 'arr', of: init.t } : init.t, e: node };
      }
      case 'index': {
        // An element of the array (#406): a number, a record (#507) or an array (milestone 4c).
        const of = array(walk(e.of), e.of, 'only an array can be indexed, such as xs[0]');
        return { t: of.of, e: { ...e, of: of.e, index: number(walk(e.index), e.index) } };
      }
      case 'call': {
        if (e.qualifier && lookup(e.qualifier) !== undefined) fail(e.span, `"${e.qualifier}" is a local name here, not a module`);
        // Functions over arrays (#376) unless a function of that name hides them, as at the top level.
        if (arrayFunction(e.fn) && sigs(e.fn) === undefined && lookup(e.fn) === undefined && takes(arrayFunction(e.fn)!, e.args.length)) {
          if (e.fn === 'range') return { t: ARR, e: { ...e, args: e.args.map(a => number(walk(a), a)) } };
          // isNone (#547) takes one number, missing or not.
          if (e.fn === 'isNone') return { t: NUM, e: { ...e, args: e.args.map(a => number(walk(a), a)) } };
          if (e.fn === 'text') {
            const problem = formatProblem(e);
            if (problem) fail(problem.span, problem.message);
            return { t: STR, e: { ...e, args: [number(walk(e.args[0]!), e.args[0]!), e.args[1]!] } };
          }
          if (e.fn === 'join') return { t: STR, e: { ...e, args: e.args.map(a => {
            const w = walk(a);
            if (unify(store, STR, w.t)) fail(a.span, joinProblem(show(store, w.t), store.prune(w.t).k === 'num', describe(a)));
            return w.e;
          }) } };
          // len takes any array; sum, mean, all and any take numbers (#507).
          return { t: NUM, e: { ...e, args: e.args.map(a => {
            const xs = array(walk(a), a, `${e.fn} needs an array, such as [1, 2, 3], range(1, 10) or for x in … do …`);
            return e.fn === 'len' ? xs.e : numbers(xs, a, e.fn);
          }) } };
        }
        // min/max of one value take a number or an array, as at the top level. A value whose type is
        // still open (a parameter used nowhere else) stays open, so the function takes either (#409 review).
        if ((e.fn === 'min' || e.fn === 'max') && e.args.length === 1 && lookup(e.fn) === undefined && !sigs(e.fn)) {
          const only = walk(e.args[0]!);
          const ot = store.prune(only.t);
          if (ot.k === 'str') fail(e.args[0]!.span, `${what(e.args[0]!)} is a string; ${e.fn} takes a number or an array`);
          else if (ot.k === 'rec' || (ot.k === 'var' && store.needs.get(ot.id)?.size)) fail(e.args[0]!.span, `${what(e.args[0]!)} is a record; ${e.fn} takes a number or an array`);
          else if (ot.k === 'arr') return { t: NUM, e: { ...e, args: [numbers({ e: only.e, of: ot.of }, e.args[0]!, e.fn)] } };
          else if (ot.k === 'var') minMax.push({ t: only.t, at: e.args[0]!, fn: e.fn });
          return { t: NUM, e: { ...e, args: [only.e] } };
        }
        const { args: walked, expr } = moduleArguments<T>(e, walk, t => {
          const type = store.prune(t);
          return type.k === 'rec' ? type.fields : undefined;
        }, fail);
        const at = e.moduleKeys ? walked.map(() => e.args[0]!) : e.args;
        if (builtin(e.fn)) return { t: NUM, e: { ...e, args: walked.map((w, i) => number(w, e.args[i]!)) } };
        const sig = !e.qualifier && lookup(e.fn) !== undefined ? undefined : sigs(e.fn);
        if (!sig || sig.params.length !== walked.length) return { t: store.unknown(), e: expr };
        const inst = instantiate(store, sig);
        inst.params.forEach((p, i) => {
          const why = unify(store, p, walked[i]!.t);
          if (why) fail(at[i]!.span, `argument ${i + 1 - (e.authored?.hidden ?? 0)} of ${e.authored?.name ?? e.fn} ${why}`);
        });
        calls.push({ fn: e.fn, sig, inst, span: e.span, args: at });
        for (const id of sig.numbers ?? []) { const v = inst.vars.get(id); if (v) minMax.push({ t: v, at: e, fn: e.fn, call: true }); }
        return { t: inst.result, e: expr };
      }
      case 'block': {
        const scope = new Map<string, T | null>(e.defs.map(d => [d.name, null]));
        scopes.push(scope);
        const defs: LocalDefinition[] = e.defs.map(d => {
          const w = walk(d.expr);
          // A repeated local is a parse error; the first one counts.
          if (scope.get(d.name) === null) scope.set(d.name, w.t);
          return { ...d, expr: w.e };
        });
        const result = walk(e.result);
        scopes.pop();
        return { t: result.t, e: { ...e, defs, result: result.e } };
      }
      case 'record': {
        const fields = new Map<string, T>();
        const exprs = e.fields.map(f => { const w = walk(f.expr); fields.set(f.name, w.t); return { ...f, expr: w.e }; });
        return { t: { k: 'rec', fields }, e: { ...e, fields: exprs } };
      }
      case 'with': {
        // `base with rec` has the base's type, so extra fields of a parameter pass through (#323).
        const base = walk(e.base), rec = walk(e.rec);
        const out: Extract<Expr, { kind: 'with' }> = { ...e, base: base.e, rec: rec.e };
        const op = e.add ? 'with new' : 'with';
        const r = store.prune(rec.t), b = store.prune(base.t);
        const broken = (): Walked => ({ t: store.unknown(), e: out });
        if (r.k === 'num' || r.k === 'str') { fail(e.rec.span, `${what(e.rec)} is ${show(store, r)}, not a record; ${op} needs a record on each side`); return broken(); }
        if (b.k === 'num' || b.k === 'str') { fail(e.base.span, `${what(e.base)} is ${show(store, b)}, not a record; ${op} needs a record on each side`); return broken(); }
        if (r.k === 'arr' || b.k === 'arr') { const side = r.k === 'arr' ? e.rec : e.base; fail(side.span, `${what(side)} is an array, not a record; ${op} needs a record on each side`); return broken(); }
        if (store.isLoose(r) || store.isLoose(b)) return { t: store.unknown(), e: unknownDerive(base.e, rec.e, store.isLoose(b), e.span) };
        if (r.k === 'var') {
          fail(e.rec.span, `${op} needs all the fields of ${what(e.rec)} to be known here`);
          return broken();
        }
        out.names = [...r.fields.keys()];
        derives.push({ e: out, base: b });
        const label = describe(e.base) ? `"${describe(e.base)}"` : 'the record';
        const at = (name: string): Span => (e.rec.kind === 'record' ? e.rec.fields.find(f => f.name === name)?.nameSpan ?? e.rec.span : e.rec.span);
        if (e.add) {
          if (b.k === 'var') {
            fail(e.base.span, `with new needs all the fields of ${what(e.base)} to be known here; it is a parameter, or comes from one, whose other fields depend on the call`);
            return broken();
          }
          for (const name of r.fields.keys())
            if (b.fields.has(name)) { fail(at(name), `${label} already has "${name}"; use with to replace it`); return broken(); }
          return { t: { k: 'rec', fields: new Map([...b.fields, ...r.fields]) }, e: out };
        }
        for (const [name, t] of r.fields) {
          let old: T | undefined;
          if (b.k === 'rec') {
            old = b.fields.get(name);
            if (!old) {
              const close = [...b.fields.keys()].filter(k => distance(k, name) <= 2).sort((x, y) => distance(x, name) - distance(y, name))[0];
              fail(at(name), `${label} has no field "${name}"${close ? `; did you mean "${close}"?` : ';'} Use with new to add a field`);
              return broken();
            }
          } else {
            const needs = store.needsOf(b);
            old = needs.get(name);
            if (!old) {
              // `r with { x: r }` would need a record whose field holds the whole record.
              if (occurs(store, b.id, t)) { fail(at(name), `"${name}" can't be set to a value that contains the record itself`); return broken(); }
              needs.set(name, t);
              continue;
            }
          }
          const why = unify(store, old, t);
          if (why) { fail(at(name), `with can't change the type of "${name}": the new value ${why}`); return broken(); }
        }
        return { t: base.t, e: out };
      }
      case 'field': {
        const of = walk(e.of);
        const t = store.prune(of.t);
        let ft: T;
        if (t.k === 'rec') {
          const f = t.fields.get(e.name);
          if (!f) {
            const close = [...t.fields.keys()].filter(k => distance(k, e.name) <= 2).sort((a, b) => distance(a, e.name) - distance(b, e.name))[0];
            fail(e.nameSpan, `${describe(e.of) ? `"${describe(e.of)}"` : 'the record'} has no field "${e.name}"${close ? `; did you mean "${close}"?` : ';'} It has ${fieldList(new Map([...t.fields.keys()].map(k => [k, 'number' as const])))}`);
            return { t: store.unknown(), e: { kind: 'num', value: 0, span: e.span } };
          }
          ft = f;
        } else if (t.k === 'arr') {
          const d = describe(e.of);
          fail(e.of.span, store.prune(t.of).k === 'rec'
            ? `${what(e.of)} is an array of records, not a record; read one element, ${d ?? 'rows'}[i].${e.name}, or a column, for r in ${d ?? 'rows'} do r.${e.name}`
            : `${what(e.of)} is an array, not a record, so it has no field "${e.name}"`);
          return { t: store.unknown(), e: { kind: 'num', value: 0, span: e.span } };
        } else if (t.k === 'var') {
          const needs = store.needsOf(t);
          ft = needs.get(e.name) ?? store.fresh();
          needs.set(e.name, ft);
        } else {
          fail(e.of.span, `${what(e.of)} is ${show(store, t)}, not a record, so it has no field "${e.name}"`);
          return { t: store.unknown(), e: { kind: 'num', value: 0, span: e.span } };
        }
        // A field of a document record is its own name (`acct.balance`), so a read never copies
        // the whole record. A field read on a record literal stays a field node, so the parser
        // still checks the other fields' names; the simplifier projects it.
        if (built.has(of.e) && of.e.kind === 'record') return { t: ft, e: of.e.fields.find(f => f.name === e.name)!.expr };
        return { t: ft, e: { ...e, of: of.e } };
      }
    }
  };
  try {
    // Keep conversion of nested parameter types inside the usual type budget.
    const paramTypes = params.map((param, i) => {
      const t = i < declaredParams.length ? fromType(store, declaredParams[i]!) : store.fresh();
      scopes[0]!.set(param, t);
      return t;
    });
    const w = walk(body);
    // Once types are known: the left side of `in` has the element type (#423, #507), an array for
    // an array of arrays (CALC-NESTED milestone 4c).
    for (const m of memberships) {
      const l = store.prune(m.t), of = store.prune(m.of);
      const elements = of.k === 'rec' ? `records { ${[...of.fields.keys()].join(', ')} }` : of.k === 'num' ? 'numbers' : of.k === 'str' ? 'strings' : of.k === 'arr' ? 'arrays' : 'its elements';
      const why = unify(store, m.of, m.t);
      if (why) {
        fail(l.k === 'var' && !store.needs.get(l.id)?.size ? m.e.left.span : m.e.span, `"in" compares ${show(store, l)} with an array of ${elements}; the types can never be equal`);
      } else comparisons.push(m);
    }
    // Through calls: min/max of an array of records.
    const numberVars = new Set<number>();
    for (const c of calls) for (const p of callConstraints(store, c.fn, c.sig, c.inst)) fail(p.index !== undefined ? c.args[p.index]!.span : c.span, p.message);
    for (const m of minMax) {
      const p = store.prune(m.t);
      if (p.k === 'var') { numberVars.add(p.id); continue; }
      // A call's own constraints were checked above; min/max written in this body is checked here.
      if (p.k === 'str' && !m.call) fail(m.at.span, `${m.fn} takes a number or an array, not a string`);
      if (p.k === 'arr' && !m.call) numbers({ e: m.at, of: p.of }, m.at, m.fn);
    }
    if (problems.length) return { body: w.e, problems };
    // Its record shape depends on the call, so the number of field comparisons isn't known here.
    // What copying each record state costs (#482): known from a closed type, otherwise only at the
    // call. Types share subtypes, so each record type is counted once (its expanded count can be
    // exponential in its depth); past MAX_SAFE_INTEGER it is Infinity.
    const counted = new Map<T, number>();
    /** Whether an array may hold records (an element still open may become one). */
    const holdsRecords = (t: T, depth = 0): boolean => {
      const p = store.prune(t);
      if (p.k !== 'arr' || depth > MAX_TYPE_DEPTH) return p.k !== 'num' && p.k !== 'str';
      const of = store.prune(p.of);
      return of.k === 'arr' ? holdsRecords(of, depth + 1) : of.k !== 'num' && of.k !== 'str';
    };
    const fieldsOf = (t: T, depth = 0): number => {
      const p = store.prune(t);
      // An array state is shared, never copied (CALC-NESTED milestone 4c), but records in it are
      // materialized at each step, at a cost known only at run time (#529 review).
      if (p.k === 'num' || p.k === 'str') return 0;
      if (p.k === 'arr') return holdsRecords(p) ? Infinity : 0;
      if (p.k !== 'rec' || depth > MAX_TYPE_DEPTH) return Infinity;
      let n = counted.get(p);
      if (n === undefined) {
        n = 0;
        // An array field is shared, not copied: one step (CALC-NESTED milestone 4b).
        for (const f of p.fields.values()) n += 1 + fieldsOf(f, depth + 1);
        if (n > Number.MAX_SAFE_INTEGER) n = Infinity;
        counted.set(p, n);
      }
      return n;
    };
    for (const st of states) { const f = fieldsOf(st.t); if (f) st.node.stateFields = f; }
    for (const c of comparisons) {
      const k = store.prune(c.t).k;
      if (k !== 'num') c.e.compareSteps = Infinity;
      if (k === 'arr' && c.e.op !== 'in') c.e.compareArrays = true;
    }
    // A base whose fields are known once the whole body is inferred (even a parameter, if a later
    // comparison fixed its shape) needn't be evaluated just to list the fields for `==`.
    for (const d of derives) {
      const b = store.prune(d.base);
      if (b.k === 'rec') d.e.all = [...b.fields.keys(), ...(d.e.add ? d.e.names ?? [] : [])];
    }
    const sigIds = new Map<number, number>();
    const memo = new Map<T, SigType>();
    const signatureParams = paramTypes.map(p => toSig(store, p, sigIds, memo));
    const result = toSig(store, w.t, sigIds, memo);
    // Only variables the signature shows can be constrained at a call.
    const ids = (vars: Set<number>): number[] => [...vars].flatMap(v => (sigIds.has(v) ? [sigIds.get(v)!] : []));
    const numbered = ids(numberVars);
    return { signature: { params: signatureParams, result, ...(numbered.length ? { numbers: numbered } : {}) }, body: w.e, problems };
  } catch (e) {
    if (!(e instanceof TooLarge)) throw e;
    return { body, problems: [{ severity: 'error', span: at, message: `the types in ${name} are too large (${LIMIT_MESSAGE})` }] };
  }
}

/** A signature as text, for messages and tests: `(a.balance: number, b) -> { value: b }`. */
export function showSignature(sig: Signature, maxParts = 200): string {
  const names = new Map<number, string>();
  const varName = (id: number): string => { let n = names.get(id); if (!n) names.set(id, n = `T${names.size + 1}`); return n; };
  // Signatures share parts, so writing one out can be exponential: stop after `maxParts` parts.
  let parts = 0;
  const go = (s: SigType, seen: Set<SigType>): string => {
    if (++parts > maxParts) return '…';
    if (s.k === 'str') return 'string';
    if (s.k === 'num') return 'number';
    // An array of numbers reads `array`, as before element types (#507); other arrays read `[T]`.
    if (s.k === 'arr') return s.of.k === 'num' ? 'array' : `[${go(s.of, seen)}]`;
    if (seen.has(s)) return '…';
    const inner = new Set(seen).add(s);
    if (s.k === 'rec') return `{ ${[...s.fields].map(([k, f]) => `${k}: ${go(f, inner)}`).join(', ')} }`;
    const needs = [...s.needs].map(([k, f]) => `${k}: ${go(f, inner)}`);
    return needs.length ? `${varName(s.id)} with { ${needs.join(', ')} }` : varName(s.id);
  };
  return `(${sig.params.map(p => go(p, new Set())).join(', ')}) -> ${go(sig.result, new Set())}`;
}
