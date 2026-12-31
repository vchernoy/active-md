import { describe, expect, it } from 'vitest';
import { createInputStore, naming } from '../src/input-store.js';
import { parse } from '../src/parser.js';
import type { InputValue } from '../src/types.js';

const store = (text: string) => createInputStore(parse([{ id: 'c', text }]));
const MIXED = `input r = {k: 0, at: {x: 1}, list: [1, 2]}
input xs = [3, 1]
input name = "A"
input n = 2`;

describe('the values of a session’s inputs', () => {
  it('lists inputs by kind, whatever their order in the document', () => {
    const inputs = store(MIXED);
    expect([...inputs.names()]).toEqual(['n', 'name', 'xs', 'r']);
    expect([...inputs.all()]).toEqual([['n', 2], ['name', 'A'], ['xs', [3, 1]], ['r', { k: 0, at: { x: 1 }, list: [1, 2] }]]);
    expect([...inputs.numbers()]).toEqual([['n', 2]]);
    expect([...inputs.fields]).toEqual([['r.k', 0], ['r.at.x', 1]]);
    expect([...inputs.arrays.keys()].sort()).toEqual(['r.list', 'xs']);
  });

  it('knows each input’s type, and no other name’s', () => {
    const inputs = store(MIXED);
    expect(['n', 'name', 'xs'].map(inputs.type)).toEqual(['number', 'string', 'array']);
    expect(inputs.type('r')).toBeInstanceOf(Map);
    expect(['r.k', 'r.list', 'nosuch'].map(inputs.type)).toEqual([undefined, undefined, undefined]);
  });

  it('reports what a write changes: an input, or a record’s changed fields', () => {
    const inputs = store(MIXED);
    const written = (name: string, value: InputValue, keepEqualRecord = true) => {
      const dirty = new Set<string>();
      inputs.write(name, value, dirty, keepEqualRecord);
      return [...dirty];
    };
    expect(written('n', 2)).toEqual([]);
    expect(written('n', 3)).toEqual(['n']);
    expect(written('xs', [3, 1])).toEqual([]);
    expect(written('xs', [1, 3])).toEqual(['xs']);
    expect(written('r', { k: 0, at: { x: 5 }, list: [1, 2] })).toEqual(['r.at.x']);
    expect(written('r', { k: 0, at: { x: 5 }, list: [9] })).toEqual(['r.list']);
    // Equal, but for the sign of a zero.
    expect(written('r', { k: -0, at: { x: 5 }, list: [9] })).toEqual([]);
    expect(written('r', { k: -0, at: { x: 5 }, list: [9] }, false)).toEqual(['r.k']);
  });

  it('counts array members through writes and a reset', () => {
    const inputs = store(MIXED);
    expect(inputs.members()).toBe(4);
    inputs.write('xs', [1, 2, 3, 4, 5], new Set(), true);
    inputs.write('r', { k: 0, at: { x: 1 }, list: [] }, new Set(), true);
    expect(inputs.members()).toBe(5);
    const dirty = new Set<string>();
    inputs.reset(dirty);
    expect([...dirty]).toEqual(['r.list', 'xs']);
    expect(inputs.members()).toBe(4);
    expect(inputs.current('r')).toEqual({ k: 0, at: { x: 1 }, list: [1, 2] });
  });
});

it('names the input in a problem that doesn’t', () => {
  expect(naming('p', 'takes a number')).toBe('p: takes a number');
  expect(['"p" takes a number', '"p.t" takes a string', '"p[0]" takes a number'].map(m => naming('p', m))).toEqual(['"p" takes a number', '"p.t" takes a string', '"p[0]" takes a number']);
  expect(naming('p', '"pq" is refused')).toBe('p: "pq" is refused');
});
