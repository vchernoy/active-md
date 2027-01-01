import { byArray } from './array-chain.js';
import { arrayFunction, builtin } from './builtins.js';
import { children } from './expr-children.js';
import type { Expr, ExprOf } from './types.js';

const arrayReferences = new WeakMap<Expr, ReadonlySet<string>>();

/**
 * Free references remaining after simplification; block locals are bound (source validation happens
 * before this pass). A call adds the document names its function reads, whatever the caller binds:
 * the body has its own scope (#275). A call to a function with an error depends on its name.
 */
export function references(e: Expr, out = new Set<string>(), bound: ReadonlySet<string> = new Set()): Set<string> {
  if (e.kind === 'ref') { if (!bound.has(e.name)) out.add(e.name); return out; }
  // A document array reads document names, whatever the reader binds (#376).
  if (e.kind === 'arrayRef') { if (e.cell.expr) for (const n of byArray(e.cell.expr, arrayReferences, x => references(x))) out.add(n); return out; }
  if (e.kind === 'call') {
    if (e.target) for (const name of e.target.free) out.add(name);
    else if (!builtin(e.fn) && !arrayFunction(e.fn)) out.add(e.fn); // an array function (#376) reads no name
  }
  if (e.kind === 'block') {
    const inner = new Set(bound);
    for (const d of e.defs) { references(d.expr, out, inner); inner.add(d.name); }
    return references(e.result, out, inner);
  }
  if (e.kind === 'for') {
    references(e.source, out, bound);
    const inner = new Set(bound).add(e.name);
    if (e.filter) references(e.filter, out, inner);
    return references(e.body, out, inner);
  }
  if (e.kind === 'loop') {
    references(e.init, out, bound);
    references(e.over, out, bound);
    return references(e.body, out, new Set(bound).add(e.state).add(e.name));
  }
  for (const c of children(e)) references(c, out, bound);
  return out;
}

/**
 * Whether `references(e)` holds any name. The simplifier asks at every level of a tree it rebuilds; this stops at the
 * first name instead of walking all of a long live expression each time (#677).
 */
export function live(e: Expr, bound: ReadonlySet<string> = new Set()): boolean {
  switch (e.kind) {
    case 'ref': return !bound.has(e.name);
    case 'arrayRef': return references(e).size > 0;
    case 'block': {
      const inner = new Set(bound);
      return e.defs.some(d => { const found = live(d.expr, inner); inner.add(d.name); return found; }) || live(e.result, inner);
    }
    case 'for': {
      const inner = new Set(bound).add(e.name);
      return live(e.source, bound) || (e.filter !== undefined && live(e.filter, inner)) || live(e.body, inner);
    }
    case 'loop': return live(e.init, bound) || live(e.over, bound) || live(e.body, new Set(bound).add(e.state).add(e.name));
    case 'call': if (e.target ? e.target.free.size > 0 : !builtin(e.fn) && !arrayFunction(e.fn)) return true;
  }
  return children(e).some(c => live(c, bound));
}

/** Locals of `e` that its result needs, directly or through other locals (#217 D2). */
export function neededLocals(e: ExprOf<'block'>): Set<string> {
  const locals = new Set(e.defs.map(d => d.name));
  const needed = new Set([...references(e.result)].filter(n => locals.has(n)));
  for (let i = e.defs.length - 1; i >= 0; i--) {
    const d = e.defs[i]!;
    if (needed.has(d.name)) for (const n of references(d.expr)) if (locals.has(n)) needed.add(n);
  }
  return needed;
}

/**
 * What a function's body reads, worked out once per body: the names, and by parameter the fields. Every call asks for
 * each of its arguments, and a body can be long (#677). Expression nodes never change once built.
 */
const bodyNames = new WeakMap<Expr, ReadonlySet<string>>();
const bodyFields = new WeakMap<Expr, Map<string, ReadonlySet<string> | undefined>>();
/** The names that a function's body reads. */
export function namesRead(body: Expr): ReadonlySet<string> {
  let names = bodyNames.get(body);
  if (!names) bodyNames.set(body, names = references(body));
  return names;
}

/**
 * The fields of `name` that `e` reads, if it uses `name` only as `name.field`; undefined if it
 * uses it any other way (passed on, returned, or hidden by a local of the same name).
 */
export function fieldsRead(e: Expr, name: string): ReadonlySet<string> | undefined {
  let byName = bodyFields.get(e);
  if (!byName) bodyFields.set(e, byName = new Map());
  if (byName.has(name)) return byName.get(name);
  const out = new Set<string>();
  const walk = (x: Expr): boolean => {
    if (x.kind === 'ref') return x.name !== name;
    if (x.kind === 'field' && x.of.kind === 'ref' && x.of.name === name) { out.add(x.name); return true; }
    if (x.kind === 'block' && x.defs.some(d => d.name === name)) return false;
    return children(x).every(walk);
  };
  const read = walk(e) ? out : undefined;
  byName.set(name, read);
  return read;
}
