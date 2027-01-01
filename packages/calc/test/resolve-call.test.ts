import { describe, expect, it } from 'vitest';
import { resolveCall } from '../src/resolve-call.js';
import { typeOf } from '../src/resolved.js';
import type { Type } from '../src/shapes.js';
import type { Expr, Signature } from '../src/types.js';
import { at, num, ref, resolving, shape, str } from './resolving.js';

const point = shape({ x: 'number' });
type Call = Extract<Expr, { kind: 'call' }>;
const TYPES: Record<string, Type> = { n: 'number', s: 'string', xs: 'array', names: 'strings', rows: { rows: point }, words: { rows: shape({ w: 'string' }) }, m: { of: 'array' }, p: point };
const NUM = { k: 'num' } as const;
const sigs = new Map<string, Signature | null>([['twice', { params: [NUM], result: NUM }], ['rate', { params: [NUM, NUM, NUM], result: NUM }], ['sum', { params: [NUM], result: { k: 'str' } }], ['len', null]]);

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

  it('of a module show an error in an override at the record that overrides, not at a default', () => {
    // The override record comes first, then the default of each input: the record gives the second and third inputs here.
    const o = shape({ years: 'string', base: point });
    const { report, resolve, scope, messages } = resolving({ o, n: 'number' });
    const e: Call = { kind: 'call', fn: 'rate', qualifier: 'bank', moduleKeys: ['n', 'years', 'base'], args: [ref('o', 1), num(1, 2), num(2, 3), num(3, 4)], span: at(9) };
    expect(typeOf(resolveCall(e, name => sigs.get(name), resolve, scope, report))).toBe('unknown');
    expect(messages()).toEqual(['1: argument 2 of rate is a string, but a number is needed', '1: argument 3 of rate is a record { x }, but a number is needed']);
  });

  it('are hidden by a local record, and a module by any local', () => {
    expect(call('twice', ['n'], { user: true, locals: { twice: point } }).messages).toEqual(['9: "twice" is a record here, not a function']);
    expect(call('twice', ['n'], { user: true, locals: { twice: 'number' } }).messages).toEqual([]);
    expect(call('bank.rate', [], { locals: { bank: 'number' }, extra: { qualifier: 'bank' } }).messages).toEqual(['9: "bank" is a local name here, not a module']);
  });
});
