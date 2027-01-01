import { describe, expect, it } from 'vitest';
import { resolveBlock } from '../src/resolve-block.js';
import { resolveCall } from '../src/resolve-call.js';
import { typeOf, type Resolve } from '../src/resolved.js';
import type { Type } from '../src/shapes.js';
import type { Expr, Signature } from '../src/types.js';
import { at, num, ref, resolving, shape, str } from './resolving.js';

const point = shape({ x: 'number' });
type Call = Extract<Expr, { kind: 'call' }>;
const TYPES: Record<string, Type> = { n: 'number', s: 'string', xs: 'array', names: 'strings', rows: { rows: point }, words: { rows: shape({ w: 'string' }) }, m: { of: 'array' }, p: point };
const NUM = { k: 'num' } as const;
const sigs = new Map<string, Signature | null>([['twice', { params: [NUM], result: NUM }], ['sum', { params: [NUM], result: { k: 'str' } }], ['len', null]]);

/** A call of `fn` with names and literals as arguments, each argument at its index. */
function call(fn: string, args: (string | Expr)[], { user = false, locals = {} as Record<string, Type>, extra = {} as Partial<Call> } = {}) {
  const { report, resolve, scope, messages } = resolving(TYPES);
  scope.enterValues(new Map(Object.entries(locals)));
  const e: Call = { kind: 'call', fn, args: args.map((a, i) => (typeof a === 'string' ? ref(a, i) : a)), span: at(9), ...extra };
  const result = resolveCall(e, name => (user ? sigs.get(name) : undefined), resolve, scope, report);
  return { type: typeOf(result), args: (result as { expr: Call }).expr.args, messages: messages() };
}

describe('calls of built-ins', () => {
  it('give their type', () => {
    expect([call('sum', ['xs']), call('range', ['n', 'n']), call('join', ['s', 's']), call('text', ['n', str('plain')]), call('isNone', ['n']), call('round', ['n']), call('max', ['xs']), call('len', ['rows'])].map(r => [r.type, r.messages]))
      .toEqual(['number', 'array', 'string', 'string', 'number', 'number', 'number', 'number'].map(type => [type, []]));
  });

  it('keep their type with a wrong number of arguments, which is reported elsewhere', () => {
    expect([call('sum', []), call('range', ['n']), call('join', ['p']), call('min', [])].map(r => [r.type, r.messages])).toEqual([['number', []], ['array', []], ['string', []], ['number', []]]);
  });

  it('say what to write instead of the wrong argument', () => {
    const problem = (fn: string, ...args: (string | Expr)[]) => call(fn, args).messages;
    expect(problem('sum', 'rows')).toEqual(['0: sum needs an array of numbers; "rows" is an array of records { x }: use a column, such as sum(for r in rows do r.x)']);
    expect(problem('sum', 'words')).toEqual(['0: sum needs an array of numbers; "words" is an array of records { w } with no numeric column']);
    expect(problem('max', 'm')).toEqual(['0: max needs an array of numbers; "m" is an array of arrays of numbers: reduce each element first, such as max(for row in m do max(row))']);
    expect(problem('mean', 'names')).toEqual(['0: mean needs an array of numbers; this is an array of strings']);
    expect(problem('len', 'n')).toEqual(['0: len needs an array, such as [1, 2, 3], range(1, 10) or for x in … do …; this is a number']);
    expect(problem('len', 'p')).toEqual(['0: len needs an array, such as [1, 2, 3], range(1, 10) or for x in … do …; this is a record']);
    expect(problem('join', 's', 'n')).toEqual(['1: join takes strings, and "n" is a number; use text(n, "plain")']);
    expect(problem('min', 'n', 'xs')).toEqual(['1: "xs" is an array; use sum(xs), len(xs), mean(xs), min(xs) or max(xs) to get a number from it']);
    expect(problem('text', 's', str('nosuch', 1)).map(m => m.slice(0, 2))).toEqual(['1:', '0:']);
  });
});

describe('calls of the document’s functions', () => {
  it('win over an array function of that name, also with an error', () => {
    expect(call('sum', ['n'], { user: true }).type).toBe('string');
    expect(call('len', ['xs'], { user: true })).toMatchObject({ type: 'unknown', messages: [] });
  });

  it('are checked against the signature', () => {
    expect(call('twice', ['n'], { user: true })).toMatchObject({ type: 'number', messages: [] });
    expect(call('twice', ['p'], { user: true })).toMatchObject({ type: 'unknown', messages: ['0: argument 1 of twice is a record { x }, but a number is needed'] });
    expect(call('twice', [], { user: true })).toMatchObject({ type: 'unknown', messages: [] });
  });

  it('are hidden by a local record, and a module by any local', () => {
    expect(call('twice', ['n'], { user: true, locals: { twice: point } }).messages).toEqual(['9: "twice" is a record here, not a function']);
    expect(call('twice', ['n'], { user: true, locals: { twice: 'number' } }).messages).toEqual([]);
    expect(call('bank.rate', [], { locals: { bank: 'number' }, extra: { qualifier: 'bank' } }).messages).toEqual(['9: "bank" is a local name here, not a module']);
  });
});

describe('a block', () => {
  const def = (name: string, expr: Expr, start = 0) => ({ name, nameSpan: at(start), expr, span: at(start) });
  function block(defs: ReturnType<typeof def>[], result: Expr) {
    const { report, resolve: plain, scope, messages } = resolving(TYPES);
    const resolve: Resolve = e => (e.kind === 'call' ? { t: 'number', expr: (scope.hidesFunction(e.fn, e.span), e) } : plain(e));
    const r = resolveBlock({ kind: 'block', defs, result, span: at(9) }, resolve, scope, report, new Map([['c', 3]]));
    return { r, type: typeOf(r), messages: messages(), names: 'expr' in r && r.expr.kind === 'block' ? r.expr.defs.map(d => d.name) : undefined };
  }

  it('makes a local for each field of a record', () => {
    expect(block([def('a', num(1)), def('q', ref('p'))], ref('a'))).toMatchObject({ type: 'number', names: ['a', 'q.x'], messages: [] });
    expect(block([def('a', num(1))], ref('rows')).type).toEqual({ rows: point });
    expect(block([def('a', num(1))], ref('p')).r).toMatchObject({ t: 'record', span: at(9), form: { k: 'block', defs: [{ name: 'a' }] } });
  });

  it('reports a name defined twice when one of the two is a record', () => {
    expect(block([def('a', num(1)), def('a', num(2), 2)], num(0)).messages).toEqual([]);
    expect(block([def('a', num(1)), def('a', ref('p'), 2)], num(0)).messages).toEqual(['2: "a" is already defined in this block (line 3)']);
    expect(block([def('a', ref('p')), def('a', num(1), 2)], num(0)).messages).toEqual(['2: "a" is already defined in this block (line 3)']);
  });

  it('reports a record read or called before its definition, after the other errors', () => {
    const early: Expr = { kind: 'call', fn: 'q', args: [], span: at(5) };
    expect(block([def('a', ref('q', 4)), def('b', early), def('q', ref('p')), def('a', ref('p'), 6)], num(0)).messages).toEqual([
      '6: "a" is already defined in this block (line 3)', '4: "q" is used before its definition in this block (line 3)', '5: "q" is a record here, not a function',
    ]);
    expect(block([def('a', ref('q', 4)), def('q', num(1))], num(0)).messages).toEqual([]);
  });
});
