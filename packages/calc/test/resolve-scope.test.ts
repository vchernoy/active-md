import { describe, expect, it } from 'vitest';
import { createScope } from '../src/resolve-scope.js';
import type { Type } from '../src/shapes.js';
import { at, num, shape } from './resolving.js';

const point = shape({ x: 'number' });
const names = (...list: string[]) => new Map(list.map((name, i) => [name, at(i)]));

describe('the names an expression can read', () => {
  it('finds a document name, then a constant, and nothing else', () => {
    const scope = createScope(name => (name === 'p' ? point : name === 'e' ? 'string' : undefined));
    expect(scope.read('p', at(0))).toEqual({ type: point, from: 'document' });
    expect(['pi', 'e', 'nosuch'].map(name => scope.read(name, at(0)).type)).toEqual(['number', 'string', 'unknown']);
  });

  it('lets a loop hide a block, a block a host’s name, and that a document name', () => {
    const scope = createScope(() => 'number', { scoped: new Map([['row', point]]) });
    expect(scope.read('row', at(0))).toEqual({ type: point, from: 'value' });
    expect([scope.isLocal('row'), scope.isLocal('n'), scope.hasLocals()]).toEqual([true, false, false]);
    scope.enterBlock(names('row')).define('row', 'string');
    expect(scope.read('row', at(0))).toEqual({ type: 'string', from: 'block' });
    scope.enterValues(new Map([['row', 'array' as const]]));
    expect(scope.read('row', at(0))).toEqual({ type: 'array', from: 'value' });
    scope.leave();
    scope.leave();
    expect(scope.read('row', at(0)).type).toBe(point);
  });

  it('remembers where the name being defined is read first, unless a local hides it', () => {
    const scope = createScope(() => 'number', { current: 'v' });
    scope.enterValues(new Map([['v', 'number' as const]]));
    expect(scope.read('v', at(1)).type).toBe('number');
    scope.leave();
    expect(scope.selfRead()).toBeUndefined();
    expect([scope.read('v', at(2)), scope.read('v', at(3))]).toEqual([{ type: 'unknown', from: 'document' }, { type: 'unknown', from: 'document' }]);
    expect(scope.selfRead()).toEqual(at(2));
  });

  it('gives a document array and its length, but no length for a local of that name', () => {
    const cell = { expr: num(1) };
    const scope = createScope(() => 'array', { arrays: name => (name === 'xs' ? cell : undefined), lengths: () => 3 });
    expect([scope.arrays?.('xs'), scope.arrays?.('ys'), scope.length('xs')]).toEqual([cell, undefined, 3]);
    scope.enterBlock(names('xs'));
    expect(scope.length('xs')).toBeUndefined();
    expect(createScope(() => 'array').length('xs')).toBeUndefined();
  });
});

describe('reads before a definition', () => {
  it('records them in the block that defines the name, with what they are', () => {
    const scope = createScope(() => point);
    const outer = scope.enterBlock(names('a', 'b'));
    outer.defining('a');
    const inner = scope.enterBlock(names('c'));
    expect(scope.read('a', at(4))).toEqual({ type: 'unknown', from: 'block' });
    expect(scope.read('b', at(5)).type).toBe('unknown');
    expect(scope.hidesFunction('b', at(6))).toBe(false);
    scope.leave();
    outer.defining(undefined);
    outer.define('a', 'number');
    expect(scope.read('a', at(7)).type).toBe('number');
    expect(inner.earlyReads).toEqual([]);
    expect(outer.earlyReads).toEqual([{ name: 'a', span: at(4), self: true }, { name: 'b', span: at(5), self: false }, { name: 'b', span: at(6), self: false, call: true }]);
    expect([outer.type('a'), outer.type('b')]).toEqual(['number', undefined]);
  });

  it('forgets the ones after a mark, in every open block', () => {
    const scope = createScope(() => undefined);
    const outer = scope.enterBlock(names('a')), inner = scope.enterBlock(names('b'));
    scope.read('a', at(1));
    const forget = scope.markEarlyReads();
    scope.read('a', at(2));
    scope.read('b', at(3));
    forget();
    expect([outer.earlyReads.length, inner.earlyReads.length]).toEqual([1, 0]);
  });

  it('knows when a call finds a record instead of a function', () => {
    const scope = createScope(() => point);
    scope.enterValues(new Map<string, Type>([['r', point], ['n', 'number']]));
    expect(['r', 'n', 'f'].map(name => scope.hidesFunction(name, at(0)))).toEqual([true, false, false]);
  });
});
