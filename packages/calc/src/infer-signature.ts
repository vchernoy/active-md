/**
 * The signature of a function (#316): made once from the types its body gives, then checked at each call with fresh
 * copies of its variables. Checking never depends on the simplifier or its specialisation cap.
 */
import { fromType, toType } from './infer-convert.js';
import { LIMIT_MESSAGE, MAX_TYPE_DEPTH, MAX_TYPE_PARTS, NUM, STR, TooLarge, tooLarge, TypeStore, type Term, type VarTerm } from './infer-types.js';
import { unify } from './infer-unify.js';
import type { Type } from './shapes.js';
import type { Signature, SigType } from './types.js';

/**
 * The signature of a function whose parameters and result have these types.
 * `numbers`: the variables passed alone to `min` or `max`.
 */
export function createSignature(store: TypeStore, params: readonly Term[], result: Term, numbers: Iterable<number>): Signature {
  const ids = new Map<number, number>();
  const memo = new Map<Term, SigType>();
  const loose = new Set<number>();
  const types = { params: params.map(p => toSig(store, p, ids, memo, loose)), result: toSig(store, result, ids, memo, loose) };
  // Only variables the signature shows can be constrained at a call.
  const shown = [...numbers].flatMap(v => (ids.has(v) ? [ids.get(v)!] : []));
  return { ...types, ...(shown.length ? { numbers: shown } : {}), ...(loose.size ? { loose: [...loose] } : {}) };
}

/** A store type as a signature type, with variables numbered from 0 in order of appearance. */
function toSig(store: TypeStore, t: Term, ids: Map<number, number>, memo: Map<Term, SigType>, loose: Set<number>, depth = 0): SigType {
  if (depth > MAX_TYPE_DEPTH || memo.size > MAX_TYPE_PARTS) tooLarge();
  t = store.prune(t);
  const done = memo.get(t);
  if (done) return done;
  if (t.k === 'num' || t.k === 'str') return t;
  if (t.k === 'arr') return { k: 'arr', of: toSig(store, t.of, ids, memo, loose, depth + 1) };
  if (t.k === 'rec') {
    const fields = new Map<string, SigType>();
    const out: SigType = { k: 'rec', fields };
    memo.set(t, out);
    for (const [name, f] of t.fields) fields.set(name, toSig(store, f, ids, memo, loose, depth + 1));
    return out;
  }
  let id = ids.get(t.id);
  if (id === undefined) ids.set(t.id, id = ids.size);
  if (store.isLoose(t)) loose.add(id);
  const needs = new Map<string, SigType>();
  const out: SigType = { k: 'var', id, needs };
  memo.set(t, out);
  for (const [name, n] of store.needed(t) ?? []) needs.set(name, toSig(store, n, ids, memo, loose, depth + 1));
  return out;
}

/** A signature with its variables copied for one call. */
export type CallCopy = { params: readonly Term[]; result: Term; vars: ReadonlyMap<number, VarTerm> };

/** Fresh copies of a signature's variables in `store`. */
export function instantiate(store: TypeStore, sig: Signature): CallCopy {
  const vars = new Map<number, VarTerm>();
  const memo = new Map<SigType, Term>();
  const loose = sig.loose ? new Set(sig.loose) : undefined;
  const go = (s: SigType): Term => {
    const done = memo.get(s);
    if (done) return done;
    if (s.k === 'str') return STR;
    if (s.k === 'num') return NUM;
    if (s.k === 'arr') return { k: 'arr', of: go(s.of) };
    if (s.k === 'rec') {
      const fields = new Map<string, Term>();
      const out: Term = { k: 'rec', fields };
      memo.set(s, out);
      for (const [name, f] of s.fields) fields.set(name, go(f));
      return out;
    }
    let v = vars.get(s.id);
    if (!v) {
      vars.set(s.id, v = loose?.has(s.id) ? store.unknown() : store.fresh());
      memo.set(s, v);
      const needs = store.needsOf(v);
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
export function callConstraints(store: TypeStore, fn: string, sig: Signature, inst: CallCopy): { index?: number; message: string }[] {
  const out: { index?: number; message: string }[] = [];
  const indexOf = (t: Term): number | undefined => { const p = store.prune(t); const i = inst.params.findIndex(q => store.prune(q) === p); return i >= 0 ? i : undefined; };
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

/**
 * Check a call to a function with a known signature, given its arguments' resolver types. Returns
 * the call's result type and one message per argument that doesn't fit, at that argument.
 */
export function checkCall(fn: string, sig: Signature, args: readonly Type[], hidden = 0): { result: Type; problems: { index?: number; message: string }[] } {
  const store = new TypeStore();
  const inst = instantiate(store, sig);
  const problems: { index?: number; message: string }[] = [];
  try {
    inst.params.forEach((p, i) => {
      if (i >= args.length) return;
      const arg = args[i]!;
      // `[]` (#507): an array whose element type is still open.
      const why = unify(store, p, arg === 'empty' ? { k: 'arr', of: store.fresh() } : fromType(store, arg));
      if (why) problems.push({ index: i, message: `argument ${i + 1 - hidden} of ${fn} ${why}` });
    });
    if (!problems.length) problems.push(...callConstraints(store, fn, sig, inst));
    return { result: problems.length ? 'unknown' : toType(store, inst.result), problems };
  } catch (e) {
    if (!(e instanceof TooLarge)) throw e;
    return { result: 'unknown', problems: [{ message: `the types in this call to ${fn} are too large (${LIMIT_MESSAGE})` }] };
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
