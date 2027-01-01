import { guardsOf, narrow } from './length-conditions.js';
import { eachOf, EMPTY, union } from './length-deps.js';
import type { Rule } from './length-rule.js';
import { deeper, Env, type Place } from './length-scope.js';
import { hull, isPoint, known, made, picked, type Lazy, type Len, type Value } from './length-values.js';
import type { Expr } from './types.js';

/** Arrays in the length analysis: made by a literal, a `for` or a `scan`, and read by an index. */

export const analyseArray: Rule<'array'> = (e, at, { value, work }) => {
  const inside = deeper(at), items: (Value | undefined)[] = [];
  for (const item of e.items) items.push(value(item, inside));
  let elem = items[0];
  for (let i = 1; i < items.length && elem; i++) elem = hull(elem, items[i], work, true);
  const n = items.length;
  return { k: 'arr', len: { min: n, max: n, exact: true, deps: EMPTY }, ...(elem ? { elem } : {}), safe: items.every(v => v?.safe) };
};

export const analyseFor: Rule<'for'> = (e, at, cx) => {
  const { value, work } = cx, inside = deeper(at);
  const source = value(e.source, inside);
  const src = source?.k === 'arr' ? source : undefined, from = src?.len;
  const filtered = !!e.filter || leavesOut(e.body);
  if (src && from && from.max === 0) return { k: 'arr', len: { min: 0, max: 0, exact: from.exact, deps: from.deps }, safe: src.safe && !filtered };
  let each: Place | null = { ...inside, env: Env.of([[e.name, known(made(src?.elem))]], work, at.env), guards: union(at.guards, eachOf(from), work) };
  if (e.filter) {
    const filter = value(e.filter, each);
    const guards = union(each.guards, guardsOf(e.filter, filter, work), work);
    each = isPoint(filter) && filter.lo === 0 ? null : narrow(e.filter, true, { ...each, guards }, cx);
  }
  const body = each ? value(e.body, each) : undefined;
  if (!src) return undefined;
  const len: Len | undefined = from && (filtered ? { min: 0, max: from.max, exact: false, deps: from.deps, ...(from.loose ? { loose: true } : {}) } : from);
  const elem = body && (filtered ? hull(body, body, work) : body);
  return { k: 'arr', ...(len ? { len } : {}), ...(elem ? { elem } : {}), safe: src.safe && !filtered && !!body && body.safe };
};
/** Whether a `for` body can leave its element out (#396): a skip in a tail position. */
function leavesOut(e: Expr): boolean {
  if (e.kind === 'skip') return true;
  if (e.kind === 'if') return e.args.some((a, i) => (i % 2 === 1 || i === e.args.length - 1) && leavesOut(a));
  if (e.kind === 'block') return leavesOut(e.result);
  return false;
}

/** `fold` and `scan`: only the length of a `scan` is known, which is its source's. */
export const analyseLoop: Rule<'loop'> = (e, at, { value, work }) => {
  const inside = deeper(at);
  const source = value(e.over, inside), init = value(e.init, inside);
  const over = source?.k === 'arr' ? source : undefined;
  if (!over?.len || over.len.max > 0) {
    // The state is known only at the start; in the body it is a record with unknown fields, or unknown.
    const state: Value | undefined = init?.k === 'rec' ? { k: 'rec', safe: true, fields: new Map([...init.fields.keys()].map((name): [string, Lazy] => [name, known(undefined)])) } : undefined;
    const env = Env.of([[e.state, known(state)], [e.name, known(made(over?.elem))]], work, at.env);
    value(e.body, { ...inside, env, guards: union(at.guards, eachOf(over?.len), work) });
  }
  return e.mode === 'scan' && over ? { k: 'arr', ...(over.len ? { len: over.len } : {}), safe: false } : undefined;
};

export const analyseIndex: Rule<'index'> = (e, at, { value, work, checks }) => {
  const inside = deeper(at);
  const of = value(e.of, inside), index = value(e.index, inside);
  if (of?.k !== 'arr') return undefined;
  const inBounds = !!of.len && index?.k === 'num' && Number.isFinite(index.lo) && Number.isFinite(index.hi) && checks.index(e, of.len, index, at);
  const elem = made(of.elem);
  return elem && { ...picked(elem, work), safe: of.safe && inBounds && index.safe && index.int };
};
