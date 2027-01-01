import { expect, it } from 'vitest';
import { EMPTY } from '../src/length-deps.js';
import { deeper, Env, type Place } from '../src/length-scope.js';
import { known, point, type Value } from '../src/length-values.js';
import { Work } from '../src/length-work.js';

const work = new Work(1);
const read = (env: Env, name: string): Value | undefined => env.get(name, work)?.force(EMPTY);

it('finds the innermost of two names', () => {
  const outer = Env.of([['a', known(point(1))], ['b', known(point(2))]], work), inner = Env.of([['a', known(point(3))]], work, outer);
  expect(['a', 'b', 'c'].map(name => read(inner, name))).toEqual([point(3), point(2), undefined]);
  expect(read(outer, 'a')).toEqual(point(1));
});

it('shows each local of a block only the ones before it, and the names outside', () => {
  const outer = Env.of([['b', known(point(0))]], work), before = new Map<string, Env>();
  const env = Env.block([{ name: 'a', v: 1 }, { name: 'b', v: 2 }, { name: 'c', v: 3 }], work, outer, (def, scope) => { before.set(def.name, scope); return known(point(def.v)); });
  const seen = (scope: Env): (number | undefined)[] => ['a', 'b', 'c'].map(name => { const v = read(scope, name); return v?.k === 'num' ? v.lo : undefined; });
  expect(seen(env)).toEqual([1, 2, 3]);
  expect([...before.values()].map(seen)).toEqual([[undefined, 0, undefined], [1, 0, undefined], [1, 2, undefined]]);
});

it('costs 12 for each name made and one for each scope searched, however many names a block has', () => {
  class Counting extends Work {
    copies = 0;
    override names(n: number): void { this.copies += n; }
    override lazies(n: number): void { this.copies += 12 * n; }
  }
  const counting = new Counting(1);
  const env = Env.block(Array.from({ length: 100 }, (_, i) => ({ name: `a${i}` })), counting, Env.of([['x', known(undefined)]], counting), () => known(undefined));
  expect(counting.copies).toBe(12 * 101);
  env.get('a99', counting);
  expect(counting.copies).toBe(12 * 101 + 1);
  env.get('nothing', counting);
  expect(counting.copies).toBe(12 * 101 + 3);
});

it('goes one level deeper and changes nothing else', () => {
  const at: Place = { env: Env.of([], work), guards: new Set(['k']), depth: 3, fns: new Set(['f']), owner: 'v' };
  expect(deeper(at)).toEqual({ ...at, depth: 4 });
  expect(at.depth).toBe(3);
});
