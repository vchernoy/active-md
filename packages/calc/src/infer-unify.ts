/** Makes two types one: what the constraints of Hindley–Milner inference come down to (#316). */
import { MAX_TYPE_DEPTH, show, tooLarge, type RecordTerm, type Term, type TypeStore, type VarTerm } from './infer-types.js';

/** Whether variable `id` occurs in `t`, including the fields other variables need. */
export const occurs = (store: TypeStore, id: number, t: Term): boolean => someVariable(store, t, v => v.id === id);
/** Whether a part of `t` is unknown because of an error elsewhere. */
export const holdsLoose = (store: TypeStore, t: Term): boolean => someVariable(store, t, v => store.isLoose(v));

/** Iterative: types can be deep. */
function someVariable(store: TypeStore, t: Term, wanted: (v: VarTerm) => boolean): boolean {
  const seen = new Set<Term>();
  const stack = [t];
  while (stack.length) {
    const u = store.prune(stack.pop()!);
    if (seen.has(u)) continue;
    seen.add(u);
    if (u.k === 'var') {
      if (wanted(u)) return true;
      stack.push(...(store.needed(u)?.values() ?? []));
    } else if (u.k === 'rec') stack.push(...u.fields.values());
    else if (u.k === 'arr') stack.push(u.of);
  }
  return false;
}

/**
 * Make `actual` fit `expected`. Returns why it can't, phrased about `actual` ("has no field "x"",
 * "is a number, but a record { a } is needed"), or undefined. Shared subtrees are compared once.
 */
export function unify(store: TypeStore, expected: Term, actual: Term, seen = new Set<string>(), depth = 0): string | undefined {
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
    const arrays = (t: Term, k: Term['k']): string => (k === 'num' ? 'an array of numbers' : show(store, t));
    return `is ${arrays(a, ak)}, but ${arrays(e, ek)} is needed${ek === ak ? `: an element ${why}` : ''}`;
  }
  if (e.k !== a.k) return `is ${show(store, a)}, but ${show(store, e)} is needed`;
  const er = e as RecordTerm, ar = a as RecordTerm;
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
function bind(store: TypeStore, v: VarTerm, t: Term, flipped: boolean, seen: Set<string>, depth: number): string | undefined {
  const needs = store.needed(v);
  if (occurs(store, v.id, t)) return 'would have to contain itself';
  if (t.k === 'num' || t.k === 'str' || t.k === 'arr') {
    if (needs?.size) return flipped ? `is used as ${show(store, v)}, but ${show(store, t)} is needed` : `is ${show(store, t)}, but ${show(store, v)} is needed`;
    store.bind(v, t);
    return undefined;
  }
  if (t.k === 'rec') {
    for (const [name, need] of needs ?? []) {
      const field = t.fields.get(name);
      if (!field) return flipped ? `is used with a field "${name}" that ${show(store, t)} doesn't have` : `has no field "${name}"`;
      const why = flipped ? unify(store, field, need, seen, depth + 1) : unify(store, need, field, seen, depth + 1);
      if (why) return `has a field "${name}" that ${why}`;
    }
    store.bind(v, t);
    return undefined;
  }
  // Two variables: the target takes over the fields both need. A field that would contain the
  // merged variable itself (`same(r, r)` with `fn same(x, y) { if(1, x, y.a) }`) has no finite type.
  store.bind(v, t);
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
