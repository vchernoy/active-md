import { describe, expect, it } from 'vitest';
import type { Definition, Expr } from '../src/index.js';
import { findSharedCalls, readPath } from '../src/shared-calls.js';
import type { ExprOf, Span, UserFunction } from '../src/types.js';

const at = (start: number): Span => ({ block: 'b', start, end: start + 4, line: 1, column: start + 1 });
const target = { name: 'f' } as UserFunction;
const call = (start: number, fn = 'f'): ExprOf<'call'> => ({ kind: 'call', fn, args: [], span: at(start), target });
const field = (of: Expr, name: string): ExprOf<'field'> => ({ kind: 'field', of, name, nameSpan: at(0), span: at(0) });
const value = (name: string, expr: Expr): Definition => ({ kind: 'value', name, expr, span: at(0), deps: new Set() });
const exprOf = (d: Definition): Expr => { if (d.kind !== 'value') throw new Error(d.kind); return d.expr; };

describe('calls whose fields several definitions read', () => {
  const definitions = [
    value('r.a', field(call(1), 'a')), value('r.in.b', field(field(call(1), 'in'), 'b')), value('r.c', field(call(1), 'c')),
    // Another call, a whole call, a built-in one, and an input.
    value('s.a', field(call(9), 'a')), value('t', call(1)), value('u', field({ ...call(20), target: undefined } as unknown as Expr, 'a')),
    { kind: 'input', name: 'k', default: 1, span: at(0), deps: new Set<string>() } as Definition,
  ];
  const calls = findSharedCalls(definitions);

  it('makes the fields of one call read one node, and leaves the others alone', () => {
    const [a, b, c, ...others] = calls.definitions;
    const first = (exprOf(a!) as ExprOf<'field'>).of;
    expect(a).toBe(definitions[0]);
    expect(exprOf(b!)).toEqual(exprOf(definitions[1]!));
    expect(((exprOf(b!) as ExprOf<'field'>).of as ExprOf<'field'>).of).toBe(first);
    expect((exprOf(c!) as ExprOf<'field'>).of).toBe(first);
    others.forEach((d, i) => expect(d).toBe(definitions[i + 3]));
  });

  it('gives the path from the call only for a shared one', () => {
    expect(calls.fieldOf(definitions[1]!)).toMatchObject({ call: { fn: 'f' }, path: [{ name: 'in' }, { name: 'b' }] });
    expect(definitions.slice(3).map(calls.fieldOf)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('makes one thing per call, also when it is nothing', () => {
    const made: number[] = [];
    const once = calls.once(c => { made.push(c.span.start); return c.span.start === 1 ? undefined : c; });
    expect([once(call(1)), once(call(1)), once(call(9))]).toMatchObject([undefined, undefined, { fn: 'f' }]);
    expect(made).toEqual([1, 9]);
  });

  it('reads a path on another expression', () => {
    const { path } = calls.fieldOf(definitions[1]!)!;
    expect(readPath(call(30), path)).toMatchObject({ kind: 'field', name: 'b', of: { kind: 'field', name: 'in', of: { kind: 'call', span: { start: 30 } } } });
  });
});
