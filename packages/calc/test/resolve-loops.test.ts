import { describe, expect, it } from 'vitest';
import { createFoldRule, resolveFor } from '../src/resolve-loops.js';
import { typeOf, type Resolve } from '../src/resolved.js';
import type { Type } from '../src/shapes.js';
import type { ArrayType, Expr } from '../src/types.js';
import { at, num, ref, resolving, shape } from './resolving.js';

const a = shape({ x: 'number' });
type Loop = Extract<Expr, { kind: 'loop' }>;

describe('for', () => {
  const loop = (types: Record<string, Type>, body: Expr, filter?: Expr) => {
    const { report, resolve, scope, messages } = resolving(types);
    const result = resolveFor({ kind: 'for', name: 'x', nameSpan: at(0), source: ref('xs', 1), body, span: at(9), ...(filter ? { filter } : {}) }, resolve, scope, report);
    return { type: typeOf(result), result, messages: messages(), open: scope.hasLocals() };
  };

  it('gives an array of its bodies, where the name is an element', () => {
    expect(loop({ xs: { rows: a } }, ref('x'))).toMatchObject({ type: { rows: a }, messages: [], open: false });
    expect([loop({ xs: 'strings' }, ref('x')), loop({ xs: 'array' }, ref('x')), loop({ xs: { of: 'array' } }, ref('x')), loop({ xs: 'empty' }, ref('x'))].map(r => r.type)).toEqual(['strings', 'array', { of: 'array' }, 'array']);
    expect(loop({ xs: 'array', x: 'string' }, ref('x')).type).toBe('array');
  });

  it('checks the source, then the filter, then the body', () => {
    expect(loop({ xs: a, s: 'string' }, ref('s'), ref('s', 3))).toMatchObject({ type: 'strings', result: { expr: { source: num(0, 1), filter: num(0, 3) } }, messages: ['1: for needs an array after "in", such as [1, 2, 3] or range(1, 10); this is a record', '3: a number is needed here; this is a string'] });
    expect(loop({ xs: 'number' }, num(1)).messages).toEqual(['1: for needs an array after "in", such as [1, 2, 3] or range(1, 10); this is a number']);
  });

  it('is unknown when neither its source nor its body is known', () => {
    expect(loop({ xs: 'unknown' }, ref('x')).type).toBe('unknown');
    expect(loop({ xs: 'unknown' }, num(1)).type).toBe('array');
  });

  it('stays within the limits', () => {
    const wide = shape(Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`f${i}`, 'number' as const])));
    expect(loop({ xs: 'array', r: wide }, ref('r', 5))).toMatchObject({ type: 'unknown', messages: ['5: this record has 2001 numeric fields in all, nested ones included (limit 2000)'] });
    const deep = (levels: number): ArrayType => (levels === 1 ? 'array' : { of: deep(levels - 1) });
    expect(loop({ xs: 'array', d: deep(64) }, ref('d'))).toMatchObject({ type: 'unknown', messages: ['9: arrays nest at most 64 deep; this one nests 65'] });
  });
});

describe('fold and scan', () => {
  const at9: Omit<Loop, 'mode' | 'init' | 'body'> = { kind: 'loop', state: 's', stateSpan: at(0), name: 'x', nameSpan: at(0), over: ref('xs', 1), span: at(9) };
  /** A loop over `xs` from `init` whose step is the name `next`; `steps` gives the type of `next` for a state's type. */
  function loop(mode: Loop['mode'], init: Type, next: Type | ((state: Type, times: number) => Type)) {
    const { report, resolve, scope, messages } = resolving({ xs: 'array', init });
    let times = 0;
    const step: Resolve = e => {
      if (e.kind !== 'ref' || e.name !== 'next') return resolve(e);
      const state = scope.read('s', at(0)).type;
      const inner = resolving({ next: typeof next === 'function' ? next(state, ++times) : next });
      report.warn(at(5), `step ${times}`);
      return inner.resolve(e);
    };
    const result = createFoldRule(step, scope, report)({ ...at9, mode, init: ref('init', 2), body: ref('next', 5) });
    return { type: typeOf(result), result, messages: messages(), times, open: scope.hasLocals() };
  }

  it('gives the last state, or an array of them all', () => {
    for (const type of ['number', 'string', 'array', a] as const) expect(loop('fold', type, type)).toMatchObject({ type, open: false });
    expect((['number', 'string', 'array', a] as const).map(type => loop('scan', type, type).type)).toEqual(['array', 'strings', { of: 'array' }, { rows: a }]);
  });

  it('copies a record state by its fields, and shares one fold among them', () => {
    expect(loop('fold', a, a).result).toMatchObject({ t: 'record', span: at(9), form: { expr: { stateFields: 1, shared: {} } } });
    expect(loop('scan', a, a).result).not.toHaveProperty('expr.shared');
    expect(loop('fold', { rows: a }, { rows: a }).result).toMatchObject({ expr: { stateFields: Infinity } });
    expect(loop('fold', 'array', 'array').result).not.toHaveProperty('expr.stateFields');
  });

  it('checks the body again with the type a step gives to a [], keeping only the last reports', () => {
    const r = loop('fold', 'empty', state => (state === 'empty' ? { of: 'empty' } : { of: 'array' }));
    expect(r).toMatchObject({ type: { of: 'array' }, times: 3, messages: ['5: step 3'] });
  });

  it('stops when every step gives a new type', () => {
    const grow = (state: Type): Type => ({ of: state as ArrayType });
    const r = loop('fold', 'empty', grow);
    expect(r).toMatchObject({ type: 'unknown', times: 5 });
    expect(r.messages[0]).toMatch(/^5: each step of fold gives the state a new type, an array of (arrays of )+empty arrays, so it has no single type; give the initial value its full type$/);
  });

  it('forgets the early reads of the tries before the last', () => {
    const { report, resolve, scope } = resolving({ xs: 'array', none: 'empty', filled: 'array' });
    const block = scope.enterBlock(new Map([['later', at(7)]]));
    scope.read('later', at(3));
    // The step reads a local that the block defines after this loop, each time the body is checked.
    const step: Resolve = e => { if (e.kind === 'ref' && e.name === 'filled') scope.read('later', e.span); return resolve(e); };
    const fold = createFoldRule(step, scope, report);
    expect(typeOf(fold({ ...at9, mode: 'fold', init: ref('none', 2), body: ref('filled', 5) }))).toBe('array');
    expect(block.earlyReads.map(read => read.span)).toEqual([at(3), at(5)]);
  });

  it('checks bodies again at most 256 times for all the loops of an expression', () => {
    const { report, resolve, scope, messages } = resolving({ xs: 'array', none: 'empty', filled: 'array' });
    const fold = createFoldRule(resolve, scope, report);
    // Each of these loops needs its body checked once more: the step fills the [] it starts from.
    const next = () => typeOf(fold({ ...at9, mode: 'fold', init: ref('none', 2), body: ref('filled', 5) }));
    expect(new Set(Array.from({ length: 256 }, next))).toEqual(new Set(['array']));
    expect(messages()).toEqual([]);
    expect(next()).toBe('unknown');
    expect(messages()).toEqual(['5: each step of fold gives the state a new type, an array of numbers, so it has no single type; give the initial value its full type']);
    // A loop whose state has its type from the start still passes.
    expect(typeOf(fold({ ...at9, mode: 'fold', init: ref('filled', 2), body: ref('filled', 5) }))).toBe('array');
  });

  it('reports a step of another type', () => {
    const problem = (init: Type, next: Type) => loop('scan', init, next).messages[0];
    expect(problem('number', 'string')).toBe('5: each step of scan gives the next state, a number like the initial value; this is a string');
    expect(problem('number', 'array')).toBe('5: each step of scan gives the next state, a number; this is an array');
    expect(problem('array', 'strings')).toBe('5: each step of scan gives the next state, an array of numbers like the initial value; this is an array of strings');
    expect(problem('array', a)).toBe('5: each step of scan gives the next state, an array of numbers like the initial value; this is a record { x }');
    expect(problem(a, shape({ x: 'string' }))).toBe('5: each step of scan gives the next state, a record of the initial value\'s type; "x" is a number in one and a string in the other');
    expect(problem(a, shape({ y: 'number' }))).toBe('5: each step of scan gives the next state, a record of the initial value\'s type: { x } and this step\'s { y }; only one has "x"');
    // A step of another kind can't stand in for the state, so the initial value does.
    expect(loop('fold', 'number', 'string').result).toMatchObject({ t: 'number', expr: { body: ref('init', 2) } });
  });

  it('leaves the state open after an error in the initial value', () => {
    expect(loop('fold', 'unknown', 'string')).toMatchObject({ type: 'unknown', messages: ['5: step 0'], result: { expr: { body: ref('next', 5) } } });
  });
});
