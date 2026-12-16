import { arrayFunction, builtin, constant } from './builtins.js';
import { describe, distance, fieldList, unknownDerive, isRows, isUnknown, markUnknown, type DocTypes, type Type } from './records.js';
import type { ArrayCell, Diagnostic, Expr, LocalDefinition, Shape, SigType, Signature, Span } from './types.js';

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

/** `arr`: an array (#406) of elements of type `of`: numbers or records (#507). Arrays of arrays are later work. */
type T = { k: 'num' } | { k: 'arr'; of: T } | { k: 'rec'; fields: Map<string, T> } | { k: 'var'; id: number };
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
  if (t.k === 'num') return 'a number';
  if (t.k === 'arr') {
    const of = store.prune(t.of);
    if (of.k === 'rec') return `an array of records { ${[...of.fields.keys()].join(', ')} }`;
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
  if (e.k === 'num' && a.k === 'num') return undefined;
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
  if (t.k === 'num' || t.k === 'arr') {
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
  if (t.k === 'num') return { k: 'num' };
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
 * What a call must still satisfy once its arguments are unified (#507): a variable that becomes an
 * array element is not an array, and one passed alone to min/max holds numbers if it is an array.
 * Returns a message per failure, with the argument it came from when one carries it.
 */
function callConstraints(store: Store, fn: string, sig: Signature, inst: { params: T[]; vars: Map<number, T> }): { index?: number; message: string }[] {
  const out: { index?: number; message: string }[] = [];
  const indexOf = (t: T): number | undefined => { const p = store.prune(t); const i = inst.params.findIndex(q => store.prune(q) === p); return i >= 0 ? i : undefined; };
  for (const id of sig.elements ?? []) {
    const v = inst.vars.get(id);
    if (v && store.prune(v).k === 'arr') { const index = indexOf(v); out.push({ ...(index !== undefined ? { index } : {}), message: `${fn} would put this array inside an array; ${NESTED_ARRAY}` }); }
  }
  for (const id of sig.numbers ?? []) {
    const v = inst.vars.get(id);
    const p = v && store.prune(v);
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
  for (const [name, t] of shape) fields.set(name, isUnknown(shape, name) ? store.unknown() : typeof t === 'string' ? NUM : fromShape(store, t, memo, depth + 1));
  return out;
}
function fromType(store: Store, t: Type): T {
  return t === 'number' ? NUM : t === 'empty' ? { k: 'arr', of: store.fresh() } : t === 'array' ? ARR : t === 'unknown' ? store.unknown() : isRows(t) ? { k: 'arr', of: fromShape(store, t.rows) } : fromShape(store, t);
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
  if (t.k === 'num') return 'number';
  if (t.k === 'arr') {
    // Keep an unresolved empty element type across the resolver boundary (#512).
    const of = store.prune(t.of);
    // An open element that needs fields (from `[]`) is a record whose shape the call doesn't fix: an
    // array of records with those fields, each marked unknown, so reading one reports nothing more.
    if (of.k === 'var' && store.needs.get(of.id)?.size) {
      const shape = new Map<string, 'number' | Shape>();
      for (const [name, need] of store.needs.get(of.id)!) {
        const ft = toType(store, need, memo, depth + 1);
        if (ft instanceof Map) shape.set(name, ft);
        else { shape.set(name, 'number'); markUnknown(shape, name); }
      }
      return { rows: shape };
    }
    if (of.k !== 'rec') return of.k === 'arr' ? 'unknown' : of.k === 'var' ? 'empty' : 'array';
    const rows = toType(store, of, memo, depth + 1);
    return typeof rows === 'object' && rows instanceof Map ? { rows } : 'unknown';
  }
  if (t.k === 'var') return 'unknown';
  const fields = new Map<string, 'number' | Shape>();
  memo.set(t, fields);
  for (const [name, f] of t.fields) {
    const ft = toType(store, f, memo, depth + 1);
    if (ft === 'unknown' || ft === 'array' || ft === 'empty' || isRows(ft)) { fields.set(name, 'number'); markUnknown(fields, name); }
    else fields.set(name, ft);
  }
  return fields;
}

export type Signatures = (fn: string) => Signature | undefined;

/**
 * What `t` holds that isn't supported yet: a record field that is an array (#406), or an array of
 * arrays (#507). Shared parts are visited once.
 */
function unsupported(store: Store, t: T, seen = new Set<T>(), depth = 0): 'field' | 'nested' | undefined {
  if (depth > MAX_TYPE_DEPTH) tooLarge();
  const p = store.prune(t);
  if (seen.has(p)) return undefined;
  seen.add(p);
  if (p.k === 'arr') return store.prune(p.of).k === 'arr' ? 'nested' : unsupported(store, p.of, seen, depth + 1);
  if (p.k !== 'rec') return undefined;
  for (const f of p.fields.values()) {
    if (store.prune(f).k === 'arr') return 'field';
    const inner = unsupported(store, f, seen, depth + 1);
    if (inner) return inner;
  }
  return undefined;
}
const NESTED_ARRAY = 'an array can\'t hold arrays yet';
const RECORD_OF_ARRAYS = (fn: string, kind: 'field' | 'nested'): string => kind === 'nested' ? `${fn} would give an array of arrays here; ${NESTED_ARRAY}` : `${fn} would give a record that holds an array here; records can't hold arrays yet`;
/** The column hint for a reduction of an array of records (#507). */
const columnHint = (fn: string, at: Expr, of: Extract<T, { k: 'rec' }>): string => {
  const d = describe(at);
  return `${fn} needs an array of numbers; ${d ? `"${d}"` : 'this'} is an array of records { ${[...of.fields.keys()].join(', ')} }: use a column, such as ${fn}(for r in ${d ?? '…'} do r.${of.fields.keys().next().value as string})`;
};
/** A record can't hold an array yet (#406); records of arrays are later work. */
const fieldHoldsArray = (name: string): string => `a record field can't hold an array yet; "${name}" could hold sum(…), len(…), mean(…), min(…) or max(…) of it`;

/**
 * Check a call to a function with a known signature, given its arguments' resolver types. Returns
 * the call's result type and one message per argument that doesn't fit, at that argument.
 */
export function checkCall(fn: string, sig: Signature, args: readonly Type[]): { result: Type; problems: { index?: number; message: string }[] } {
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
      if (why) problems.push({ index: i, message: `argument ${i + 1} of ${fn} ${why}` });
    });
    if (!problems.length) problems.push(...callConstraints(store, fn, sig, inst));
    const held = problems.length ? undefined : unsupported(store, result);
    if (held) problems.push({ message: RECORD_OF_ARRAYS(fn, held) });
    return { result: problems.length ? 'unknown' : toType(store, result), problems };
  } catch (e) {
    if (!(e instanceof TooLarge)) throw e;
    return { result: 'unknown', problems: [{ message: `the types in this call to ${fn} are too large (${LIMIT_MESSAGE})` }] };
  }
}

/** Record expressions built by `recordFromFields`: reading a field of one is that field's name. */
const built = new WeakSet<Expr>();

/** A record value built from a document record's numeric fields (`acct.balance`, …), for use at run time. */
export function recordFromFields(name: string, shape: Shape, span: Span): Expr {
  const e: Expr = {
    kind: 'record', span,
    fields: [...shape].map(([field, t]) => ({ name: field, nameSpan: span, expr: typeof t === 'string' ? { kind: 'ref', name: `${name}.${field}`, span } : recordFromFields(`${name}.${field}`, t, span) })),
  };
  built.add(e);
  return e;
}

type Walked = { t: T; e: Expr };

/**
 * Infer a function's signature from its body (#316). Also returns the body rewritten for run time:
 * a document record named in the body becomes a record value built from its numeric fields.
 */
export function inferFunction(name: string, at: Span, params: readonly string[], body: Expr, doc: DocTypes, sigs: Signatures, arrays?: (name: string) => ArrayCell | undefined):
  { signature?: Signature; body: Expr; problems: Diagnostic[] } {
  const store = new Store();
  const problems: Diagnostic[] = [];
  /** Names in scope: a type, or null for a block local not defined yet (the parser reports its use). */
  const scopes: Map<string, T | null>[] = [new Map(params.map(p => [p, store.fresh()]))];
  const paramTypes = params.map(p => scopes[0]!.get(p)!);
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
    if (t.k === 'num') { fail(at.span, `${need}; ${what(at)} is a number`); return { e: w.e, of: store.unknown() }; }
    if (t.k === 'rec') { fail(at.span, `${need}; ${what(at)} is a record`); return { e: w.e, of: store.unknown() }; }
    if (t.k === 'arr') return { e: w.e, of: t.of };
    const of = store.fresh();
    const why = unify(store, { k: 'arr', of }, w.t);
    if (why) fail(at.span, `${what(at)} ${why}`);
    return { e: w.e, of };
  };
  /** An array of numbers where one is needed (#507): `sum`, `mean`, and `min`/`max` of one array; a column hint for records. */
  const numbers = (a: { e: Expr; of: T }, at: Expr, fn: string, message?: string): Expr => {
    const of = store.prune(a.of);
    if (of.k === 'rec') { fail(at.span, message ?? columnHint(fn, at, of)); return a.e; }
    const why = unify(store, NUM, a.of);
    if (why) fail(at.span, `the elements of ${what(at)} must be numbers here: an element ${why}`);
    return a.e;
  };
  /** Arrays made in the body (literals, for, scan), checked once types are known: none may hold arrays (#507). */
  const made: { t: T; span: Span; items?: { t: T; span: Span }[] }[] = [];
  /** The states of fold/scan loops (#482), checked once types are known: a number or a record, never an array. */
  const states: { t: T; span: Span; message: string; node: Extract<Expr, { kind: 'loop' }> }[] = [];
  /** Types that become array elements through calls, and arguments of min/max of one value whose type is open (#507). */
  const elementTypes: { t: T; span: Span }[] = [];
  const minMax: { t: T; at: Expr; fn: string; call?: true }[] = [];
  const calls: { fn: string; sig: Signature; inst: ReturnType<typeof instantiate>; span: Span; args: Expr[] }[] = [];
  /** Record fields typed in the body, checked once types are known: none may hold an array (#406). */
  const fieldTypes: { name: string; t: T; span: Span }[] = [];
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
      case 'num': return { t: NUM, e };
      case 'ref': {
        const local = lookup(e.name);
        if (local) return { t: local, e };
        if (local === null) return { t: store.unknown(), e };
        const t = doc(e.name);
        if (t === 'array' || t === 'empty' || isRows(t)) {
          // A document array is read in document scope, as at the top level (#376, #406).
          const cell = arrays?.(e.name);
          return { t: fromType(store, t), e: cell ? { kind: 'arrayRef', name: e.name, cell, span: e.span } : e };
        }
        if (t !== undefined && typeof t !== 'string') return { t: fromShape(store, t), e: recordFromFields(e.name, t, e.span) };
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
          if (why) fail(e.right.span, `the two sides of ${e.op} must have the same type: the right side ${why}`);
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
        return { t: NUM, e: { ...e, left: number(left, e.left), right: number(right, e.right) } };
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
          if (why) fail(e.args[i]!.span, `the branches of if must have the same type: this branch ${why}`);
        });
        return { t: result ?? NUM, e: { ...e, args } };
      }
      // A document array in a function body (#406); its type comes from the reference that made it.
      case 'arrayRef': return { t: doc(e.name) === 'empty' ? fromType(store, 'empty') : ARR, e };
      // A left-out element fits the other branches of its if, whatever their type (#396, #507).
      case 'skip': return { t: store.fresh(), e };
      case 'array': {
        // Every element has the same type: numbers or records of one shape (#507).
        const of = store.fresh();
        const typed: { t: T; span: Span }[] = [];
        const items = e.items.map((item, i) => {
          const w = walk(item);
          typed.push({ t: w.t, span: item.span });
          const why = unify(store, of, w.t);
          if (why) fail(item.span, `every element of an array has the same type: element ${i + 1} ${why}`);
          return w.e;
        });
        const t: T = { k: 'arr', of };
        made.push({ t, span: e.span, items: typed });
        return { t, e: { ...e, items } };
      }
      case 'for': {
        const source = array(walk(e.source), e.source, 'for needs an array after "in", such as [1, 2, 3] or range(1, 10)');
        // The name is an element of the source: a number or a record (#507).
        scopes.push(new Map([[e.name, source.of]]));
        const filter = e.filter ? number(walk(e.filter), e.filter) : undefined;
        const body = walk(e.body);
        scopes.pop();
        const t: T = { k: 'arr', of: body.t };
        made.push({ t, span: e.body.span });
        return { t, e: { ...e, source: source.e, ...(filter ? { filter } : {}), body: body.e } };
      }
      case 'loop': {
        // fold/scan (#451): the state is a number, or a record of the same type at every step
        // (CALC-NESTED milestone 2, #482). It is never an array; that is checked once types are known.
        const stateArray = `the state of ${e.mode} is a number or a record; this is an array`;
        const init = walk(e.init);
        const over = array(walk(e.over), e.over, `${e.mode} needs an array after "in", such as [1, 2, 3] or range(1, 10)`);
        const of = store.prune(over.of);
        const source = numbers(over, e.over, e.mode, of.k === 'rec' ? `${e.mode} over an array of records isn't supported yet; loop over a column, such as for r in ${describe(e.over) ?? '…'} do r.${of.fields.keys().next().value as string}` : undefined);
        scopes.push(new Map([[e.state, init.t], [e.name, NUM]]));
        const body = walk(e.body);
        scopes.pop();
        // An array initial value is reported once, below, with the other states.
        if (store.prune(init.t).k !== 'arr') {
          const step = `each step of ${e.mode} gives the next state, ${show(store, init.t)} like the initial value`;
          const why = store.prune(body.t).k === 'arr' ? undefined : unify(store, init.t, body.t);
          if (store.prune(body.t).k === 'arr') fail(e.body.span, `${step}; this is an array`);
          else if (why) fail(e.body.span, `${step}; this step ${why}`);
        }
        const node: Extract<Expr, { kind: 'loop' }> = { ...e, init: init.e, over: source, body: body.e };
        states.push({ t: init.t, span: e.init.span, message: stateArray, node });
        return { t: e.mode === 'scan' ? { k: 'arr', of: init.t } : init.t, e: node };
      }
      case 'index': {
        // An element of the array (#406): a number or a record (#507).
        const of = array(walk(e.of), e.of, 'only an array can be indexed, such as xs[0]');
        return { t: of.of, e: { ...e, of: of.e, index: number(walk(e.index), e.index) } };
      }
      case 'call': {
        // Functions over arrays (#376) unless a function of that name hides them, as at the top level.
        if (arrayFunction(e.fn) && !sigs(e.fn) && lookup(e.fn) === undefined && e.args.length === arrayFunction(e.fn)!.args) {
          if (e.fn === 'range') return { t: ARR, e: { ...e, args: e.args.map(a => number(walk(a), a)) } };
          // len takes any array; sum and mean take numbers (#507).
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
          if (ot.k === 'rec' || (ot.k === 'var' && store.needs.get(ot.id)?.size)) fail(e.args[0]!.span, `${what(e.args[0]!)} is a record; ${e.fn} takes a number or an array`);
          else if (ot.k === 'arr') return { t: NUM, e: { ...e, args: [numbers({ e: only.e, of: ot.of }, e.args[0]!, e.fn)] } };
          else if (ot.k === 'var') minMax.push({ t: only.t, at: e.args[0]!, fn: e.fn });
          return { t: NUM, e: { ...e, args: [only.e] } };
        }
        const walked = e.args.map(walk);
        if (builtin(e.fn)) return { t: NUM, e: { ...e, args: walked.map((w, i) => number(w, e.args[i]!)) } };
        const sig = lookup(e.fn) !== undefined ? undefined : sigs(e.fn);
        if (!sig || sig.params.length !== walked.length) return { t: store.unknown(), e: { ...e, args: walked.map(w => w.e) } };
        const inst = instantiate(store, sig);
        inst.params.forEach((p, i) => {
          const why = unify(store, p, walked[i]!.t);
          if (why) fail(e.args[i]!.span, `argument ${i + 1} of ${e.fn} ${why}`);
        });
        const held = unsupported(store, inst.result);
        if (held) fail(e.span, RECORD_OF_ARRAYS(e.fn, held));
        calls.push({ fn: e.fn, sig, inst, span: e.span, args: e.args });
        for (const id of sig.elements ?? []) { const v = inst.vars.get(id); if (v) elementTypes.push({ t: v, span: e.span }); }
        for (const id of sig.numbers ?? []) { const v = inst.vars.get(id); if (v) minMax.push({ t: v, at: e, fn: e.fn, call: true }); }
        return { t: inst.result, e: { ...e, args: walked.map(w => w.e) } };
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
        const exprs = e.fields.map(f => { const w = walk(f.expr); fields.set(f.name, w.t); fieldTypes.push({ name: f.name, t: w.t, span: f.expr.span }); return { ...f, expr: w.e }; });
        return { t: { k: 'rec', fields }, e: { ...e, fields: exprs } };
      }
      case 'with': {
        // `base with rec` has the base's type, so extra fields of a parameter pass through (#323).
        const base = walk(e.base), rec = walk(e.rec);
        const out: Extract<Expr, { kind: 'with' }> = { ...e, base: base.e, rec: rec.e };
        const op = e.add ? 'with new' : 'with';
        const r = store.prune(rec.t), b = store.prune(base.t);
        const broken = (): Walked => ({ t: store.unknown(), e: out });
        if (r.k === 'num') { fail(e.rec.span, `${what(e.rec)} is a number, not a record; ${op} needs a record on each side`); return broken(); }
        if (b.k === 'num') { fail(e.base.span, `${what(e.base)} is a number, not a record; ${op} needs a record on each side`); return broken(); }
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
        for (const [n, ft] of r.fields) fieldTypes.push({ name: n, t: ft, span: at(n) });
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
          fail(e.of.span, `${what(e.of)} is a number, not a record, so it has no field "${e.name}"`);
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
    const w = walk(body);
    // Once types are known: the left side of `in` has the element type (#423, #507), no record
    // field holds an array (#406), and no array holds arrays (#507).
    for (const m of memberships) {
      const l = store.prune(m.t), of = store.prune(m.of);
      const elements = of.k === 'rec' ? `records { ${[...of.fields.keys()].join(', ')} }` : of.k === 'num' ? 'numbers' : 'its elements';
      if (l.k === 'arr') { fail(m.e.span, `"in" compares ${show(store, l)} with an array of ${elements}; ${of.k === 'num' || of.k === 'rec' ? 'the types can never be equal' : 'arrays of arrays aren\'t supported yet'}`); continue; }
      const why = unify(store, m.of, m.t);
      if (why) {
        fail(l.k === 'var' && !store.needs.get(l.id)?.size ? m.e.left.span : m.e.span, `"in" compares ${show(store, l)} with an array of ${elements}; the types can never be equal`);
      } else comparisons.push(m);
    }
    for (const f of fieldTypes) if (store.prune(f.t).k === 'arr') fail(f.span, fieldHoldsArray(f.name));
    for (const st of states) {
      if (store.prune(st.t).k === 'arr') fail(st.span, st.message);
      else elementTypes.push({ t: st.t, span: st.span });
    }
    for (const m of made) {
      if (unsupported(store, m.t) === 'nested') fail((m.items?.find(i => store.prune(i.t).k === 'arr') ?? m).span, NESTED_ARRAY);
      else elementTypes.push({ t: (m.t as Extract<T, { k: 'arr' }>).of, span: m.span });
    }
    // Through calls: an argument that would become an array element, or min/max of an array of records.
    const elementVars = new Set<number>(), numberVars = new Set<number>();
    for (const x of elementTypes) {
      const p = store.prune(x.t);
      if (p.k === 'var') elementVars.add(p.id);
    }
    for (const c of calls) for (const p of callConstraints(store, c.fn, c.sig, c.inst)) fail(p.index !== undefined ? c.args[p.index]!.span : c.span, p.message);
    for (const m of minMax) {
      const p = store.prune(m.t);
      if (p.k === 'var') { numberVars.add(p.id); continue; }
      // A call's own constraints were checked above; min/max written in this body is checked here.
      if (p.k === 'arr' && !m.call) numbers({ e: m.at, of: p.of }, m.at, m.fn);
    }
    if (problems.length) return { body: w.e, problems };
    // Its record shape depends on the call, so the number of field comparisons isn't known here.
    // What copying each record state costs (#482): known from a closed type, otherwise only at the
    // call. Types share subtypes, so each record type is counted once (its expanded count can be
    // exponential in its depth); past MAX_SAFE_INTEGER it is Infinity.
    const counted = new Map<T, number>();
    const fieldsOf = (t: T, depth = 0): number => {
      const p = store.prune(t);
      if (p.k === 'num') return 0;
      if (p.k !== 'rec' || depth > MAX_TYPE_DEPTH) return Infinity;
      let n = counted.get(p);
      if (n === undefined) {
        n = 0;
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
    const params = paramTypes.map(p => toSig(store, p, sigIds, memo));
    const result = toSig(store, w.t, sigIds, memo);
    // Only variables the signature shows can be constrained at a call.
    const ids = (vars: Set<number>): number[] => [...vars].flatMap(v => (sigIds.has(v) ? [sigIds.get(v)!] : []));
    const elements = ids(elementVars), numbered = ids(numberVars);
    return { signature: { params, result, ...(elements.length ? { elements } : {}), ...(numbered.length ? { numbers: numbered } : {}) }, body: w.e, problems };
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
