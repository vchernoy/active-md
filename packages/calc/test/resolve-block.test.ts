import { describe, expect, it } from 'vitest';
import { resolveBlock } from '../src/resolve-block.js';
import { typeOf, type Resolve } from '../src/resolved.js';
import type { Expr } from '../src/types.js';
import { at, num, ref, resolving, shape } from './resolving.js';

const point = shape({ x: 'number' });

describe('a block', () => {
  const def = (name: string, expr: Expr, start = 0) => ({ name, nameSpan: at(start), expr, span: at(start) });
  function block(defs: ReturnType<typeof def>[], result: Expr) {
    const { report, resolve: plain, scope, messages } = resolving({ p: point, rows: { rows: point } });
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
