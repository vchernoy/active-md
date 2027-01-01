import { describe, expect, it } from 'vitest';
import { createDefinitionGraph } from '../src/definition-graph.js';
import { createIndexHeap } from '../src/index-heap.js';
import { parse } from '../src/parser.js';

describe('the graph of definitions', () => {
  const program = parse([{ id: 'c', text: `input a = 1
input b = 1
input xs = [1, 2]
near = a * 2
far = near + b
top = sum(xs) + far
other = b + 1` }]);
  const graph = createDefinitionGraph(program.definitions, ['xs']);
  const visited = (names: string[], changes: (name: string) => boolean = () => true): string[] => {
    const seen: string[] = [];
    graph.walk(names, d => { seen.push(d.name); return changes(d.name); });
    return seen;
  };

  it('visits what a change reaches, each definition once and after what it reads', () => {
    expect(visited(['a'])).toEqual(['a', 'near', 'far', 'top']);
    expect(visited(['b', 'a'])).toEqual(program.definitions.map(d => d.name));
    expect(visited(['xs'])).toEqual(['top']);
    expect(visited(['nosuch'])).toEqual([]);
  });

  it('stops where a result stays the same', () => {
    expect(visited(['a'], name => name !== 'near')).toEqual(['a', 'near']);
  });
});

it('takes numbers out of a heap smallest first', () => {
  const heap = createIndexHeap();
  const numbers = Array.from({ length: 200 }, (_, i) => (i * 73) % 199);
  const taken: number[] = [];
  // Put some back in between, as a pass does.
  numbers.slice(0, 100).forEach(heap.push);
  for (let i = 0; i < 40; i++) taken.push(heap.pop()!);
  const rest = [...numbers.slice(0, 100)].sort((a, b) => a - b).slice(40).concat(numbers.slice(100)).sort((a, b) => a - b);
  numbers.slice(100).forEach(heap.push);
  expect(taken).toEqual([...numbers.slice(0, 100)].sort((a, b) => a - b).slice(0, 40));
  expect(rest.map(() => heap.pop())).toEqual(rest);
  expect(heap.pop()).toBeUndefined();
});
