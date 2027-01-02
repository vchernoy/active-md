import { describe, expect, it } from 'vitest';
import type { Locals } from '../src/simplify-facts.js';
import { createFunctionCopies, neededArgument, unreadArgument, withBody } from '../src/simplify-functions.js';
import type { Expr, ExprOf, Span, UserFunction } from '../src/types.js';
import { written } from './expression-helpers.js';

const span: Span = { block: 'b', start: 0, end: 0, line: 1, column: 1 };
const num = (value: number, steps?: number): Expr => ({ kind: 'num', value, span, ...(steps === undefined ? {} : { steps }) });
const ref = (name: string): Expr => ({ kind: 'ref', name, span });
const functions = written('input k = 1 in 0..9\nfn f(a, b) a + k\nfn r(a, b) { x: a.p, y: b }\nfn pass(a) { t = a; t }\n').program.functions!;
const fn = (name: string): UserFunction => functions.get(name)!;
const call = (target: UserFunction, ...args: Expr[]): ExprOf<'call'> => ({ kind: 'call', fn: target.name, args, span, target });

/** Function copies over a visit that puts the known locals in, and records what it was asked for. */
function setup() {
  const visits: { e: Expr; scope: Locals }[] = [];
  const put = (e: Expr, scope: Locals): Expr => {
    if (e.kind === 'ref') { const v = scope.get(e.name); return typeof v === 'number' ? num(v) : e; }
    if (e.kind === 'block') return { ...e, result: put(e.result, scope) };
    return e.kind === 'bin' ? { ...e, left: put(e.left, scope), right: put(e.right, scope) } : e;
  };
  const prepared = new Map<string, UserFunction>();
  const copies = createFunctionCopies(prepared, (e, scope = new Map()) => { visits.push({ e, scope }); return put(e, scope); });
  return { copies, visits, prepared };
}

describe('copies of functions', () => {
  it('prepares a function once, with its parameters live', () => {
    const { copies, visits, prepared } = setup();
    const f = copies.prepare(fn('f'));
    expect([...visits[0]!.scope]).toEqual([['a', null], ['b', null]]);
    expect([...f.free]).toEqual(['k']);
    expect(copies.prepare(fn('f'))).toBe(f);
    expect(copies.prepare(f)).toBe(f);
    expect(visits).toHaveLength(1);
    expect(prepared.get('f')).toBe(f);
  });

  it('never looks a copy up by name again', () => {
    const { copies } = setup();
    const f = copies.prepare(fn('f'));
    const copy = withBody(f, num(3));
    expect(copies.prepare(copy)).toBe(copy);
  });

  it('puts constant arguments in, and moves their cost to the call', () => {
    const { copies } = setup();
    const f = copies.prepare(fn('f')), args = [num(4, 10), ref('k')];
    const special = copies.specialise(call(f, ...args), f, args) as ExprOf<'call'>;
    expect(special).toMatchObject({ steps: 1 + 10, args: [{ value: 4, steps: 0 }, { name: 'k' }], target: { name: 'f', body: { result: { left: { value: 4 }, right: { name: 'k' } } } } });
    expect([...special.target!.free]).toEqual(['k']);
  });

  it('makes no copy without a constant argument, and at most 64 for one expression', () => {
    const { copies } = setup();
    const f = copies.prepare(fn('f'));
    expect(copies.specialise(call(f, ref('k'), ref('k')), f, [ref('k'), ref('k')])).toBeUndefined();
    const made = Array.from({ length: 70 }, (_, i) => copies.specialise(call(f, num(i), ref('k')), f, [num(i), ref('k')]));
    expect(made.filter(Boolean)).toHaveLength(64);
    expect(made[63]).toBeDefined();
  });

  it('reduces a body to one field once, through the local that holds the record', () => {
    const { copies, visits } = setup();
    const r = copies.prepare(fn('r')), pass = copies.prepare(fn('pass'));
    const x = copies.projected(r, 'x', span);
    expect(copies.projected(r, 'x', span)).toBe(x);
    expect(copies.projected(pass, 'z', span)).toMatchObject({ kind: 'block', result: { kind: 'field', name: 'z', of: { kind: 'ref', name: 'a' } } });
    expect(visits).toHaveLength(4);
  });
});

describe('the argument a call must pass', () => {
  const record: Expr = { kind: 'record', fields: [{ name: 'p', nameSpan: span, expr: num(1) }, { name: 'q', nameSpan: span, expr: ref('k') }], span };

  it('is left out when the body never reads the parameter', () => {
    expect(neededArgument(fn('f'), 1, ref('k'))).toBeUndefined();
    expect(unreadArgument(ref('k'))).toEqual({ kind: 'num', value: 0, span, steps: 0, unread: true });
  });

  it('is a record literal with only the fields read', () => {
    expect(neededArgument(fn('r'), 0, record)).toMatchObject({ kind: 'record', fields: [{ name: 'p' }] });
    // The whole record, or not a literal: as it is.
    expect(neededArgument(fn('r'), 1, record)).toBe(record);
    const name = ref('k');
    expect(neededArgument(fn('r'), 0, name)).toBe(name);
  });
});
