/*
 * Computed arrays in change sets (#413). A computed array has no definition, so the definition pass
 * can't see it change. A session reports it when its value changed, if a host has read it, and
 * whenever a name it reads changed, if not.
 */
import { describe, expect, it } from 'vitest';
import { createSession, parse } from '../src/index.js';

function session(source: string) {
  const program = parse([{ id: 'b', text: source }]);
  expect(program.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  const s = createSession(program);
  const heard: string[][] = [];
  s.subscribe(changed => heard.push([...changed].sort()));
  return { s, heard, last: () => heard[heard.length - 1] ?? [] };
}

const items = (r: unknown) => (r as { items: unknown }).items;

describe('computed arrays in change sets (#413)', () => {
  it('reports an array whose value changed, and get gives the new value', () => {
    const { s, last } = session('input n = 2 in 0..10\nxs = range(1, n)');
    expect(items(s.get('xs'))).toEqual([1, 2]);
    s.set('n', 3);
    expect(last()).toEqual(['n', 'xs']);
    expect(items(s.get('xs'))).toEqual([1, 2, 3]);
  });

  it('reports an unread array whenever a name it reads changed, without comparing', () => {
    const { s, last } = session('input n = 4 in 0..10\nxs = range(1, min(n, 3))');
    s.set('n', 5);
    expect(last()).toEqual(['n', 'xs']);
  });

  it("doesn't report a read array whose value stayed the same", () => {
    const { s, last } = session('input n = 4 in 0..10\nxs = range(1, min(n, 3))');
    expect(items(s.get('xs'))).toEqual([1, 2, 3]);
    s.set('n', 5);
    expect(last()).toEqual(['n']);
    s.set('n', 2);
    expect(last()).toEqual(['n', 'xs']);
    expect(items(s.get('xs'))).toEqual([1, 2]);
  });

  it("doesn't report or re-evaluate an array when an unrelated input changes", () => {
    const { s, last } = session('input n = 2 in 0..10\ninput m = 1 in 0..10\nxs = range(1, n)\ny = m * 2');
    const before = s.get('xs');
    s.set('m', 4);
    expect(last()).toEqual(['m', 'y']);
    // The cached, frozen result is the same object: nothing evaluated it again.
    expect(s.get('xs')).toBe(before);
    expect(Object.isFrozen(before)).toBe(true);
  });

  it('get returns the same frozen result until a change', () => {
    const { s } = session('input n = 2 in 0..10\nxs = range(1, n)');
    const a = s.get('xs');
    expect(s.get('xs')).toBe(a);
    s.set('n', 3);
    const b = s.get('xs');
    expect(b).not.toBe(a);
    expect(s.get('xs')).toBe(b);
  });

  it('follows arrays built from arrays, and arrays read through a function', () => {
    const { s, last } = session([
      'input n = 2 in 0..10',
      'fn upto(k) range(1, k)',
      'xs = range(1, n)',
      'ys = for x in xs do x * 10',
      'zs = upto(n + 1)',
      'other = [1, 2]',
    ].join('\n'));
    for (const name of ['xs', 'ys', 'zs', 'other']) s.get(name);
    s.set('n', 3);
    expect(last()).toEqual(['n', 'xs', 'ys', 'zs']);
    expect(items(s.get('ys'))).toEqual([10, 20, 30]);
    expect(items(s.get('zs'))).toEqual([1, 2, 3, 4]);
  });

  it('matches a record field the array reads', () => {
    const { s, last } = session('input n = 2 in 0..10\nr = { k: n, j: 1 }\nxs = range(1, r.k)');
    s.get('xs');
    s.set('n', 3);
    expect(last()).toContain('xs');
    expect(items(s.get('xs'))).toEqual([1, 2, 3]);
  });

  it('reports arrays of records that change', () => {
    const { s, last } = session('input n = 2 in 0..10\nrows = for i in range(1, n) do { i: i, sq: i * i }');
    expect(items(s.get('rows'))).toEqual([{ i: 1, sq: 1 }, { i: 2, sq: 4 }]);
    s.set('n', 3);
    expect(last()).toEqual(['n', 'rows']);
    expect(items(s.get('rows'))).toEqual([{ i: 1, sq: 1 }, { i: 2, sq: 4 }, { i: 3, sq: 9 }]);
  });

  it('reports an array built from an array input', () => {
    const { s, last } = session('input sel = [1, 2] in 0..10\ndoubled = for v in sel do v * 2');
    expect(items(s.get('doubled'))).toEqual([2, 4]);
    s.set('sel', [3]);
    expect(last()).toEqual(['doubled', 'sel']);
    expect(items(s.get('doubled'))).toEqual([6]);
  });

  it('reports changes to and from an error, and between different errors', () => {
    const { s, last } = session('input n = 1 in 0..10\nxs = range(1, min(n, 5) * 4000)');
    expect(s.get('xs')?.kind).toBe('array');
    s.set('n', 3);
    expect(last()).toEqual(['n', 'xs']);
    expect(s.get('xs')).toMatchObject({ kind: 'error', message: 'range(1, 12000) would have 12000 elements (limit 10000)' });
    s.set('n', 4);
    expect(last()).toEqual(['n', 'xs']);
    expect(s.get('xs')).toMatchObject({ kind: 'error', message: 'range(1, 16000) would have 16000 elements (limit 10000)' });
    s.set('n', 5);
    s.set('n', 6);
    // The same message at the same position: the same result, so not reported.
    expect(last()).toEqual(['n']);
    s.set('n', 1);
    expect(last()).toEqual(['n', 'xs']);
    expect(items(s.get('xs'))).toHaveLength(4000);
  });

  it('reset and apply follow the same rules', () => {
    const { s, last, heard } = session('input n = 2 in 0..10\nxs = range(1, n)\nflat = range(1, min(n, 2))');
    s.get('xs');
    s.get('flat');
    s.set('n', 5);
    expect(last()).toEqual(['n', 'xs']);
    s.reset();
    expect(last()).toEqual(['n', 'xs']);
    expect(items(s.get('xs'))).toEqual([1, 2]);
    expect(s.apply('{ n: 4 }')).toBeUndefined();
    expect(last()).toEqual(['n', 'xs']);
    expect(items(s.get('xs'))).toEqual([1, 2, 3, 4]);
    const calls = heard.length;
    expect(s.apply('{ n: 4 }')).toBeUndefined();
    expect(heard.length).toBe(calls);
  });
});
