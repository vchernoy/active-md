import { describe, expect, it } from 'vitest';
import { ArrayReuse, plainArraySize } from '../src/array-reuse.js';
import { Budget } from '../src/budget.js';
import { DocumentArrayStore, type DocumentArrayEntry } from '../src/document-array-store.js';
import type { Value } from '../src/values.js';

const list = (...items: Value[]): Value => ({ items });

/** A pass that reads arrays of `store`. Each array of `arrays` takes ten steps, and reads others first. */
function pass(store: DocumentArrayStore, arrays: Record<string, readonly string[]>, max = 1000, nesting = 20) {
  const budget = new Budget(max, nesting, false, false, store), done = new Map<string, Value>(), reuse = new ArrayReuse(store, done);
  const evaluated: string[] = [];
  const read = (name: string): Value => {
    const known = done.get(name);
    if (known) { reuse.again(name); return known; }
    let value = reuse.take(name, budget);
    if (!value) {
      const build = reuse.start(name, budget);
      budget.enter();
      try {
        for (const other of arrays[name]!) read(other);
        budget.step(10);
      } catch (e) { budget.leave(); reuse.fail(build, budget); throw e; }
      budget.leave();
      evaluated.push(name);
      reuse.finish(build, value = list(name), budget);
    }
    done.set(name, value);
    return value;
  };
  return { read, evaluated, took: () => max - budget.own(), budget, reuse };
}

const chain = { a: [], b: ['a'], c: ['b'], d: ['b', 'a'] };

describe('arrays of one pass in the next', () => {
  it('are taken with what they and the arrays they read cost', () => {
    const store = new DocumentArrayStore();
    pass(store, chain).read('c');
    expect(store.get('c')).toMatchObject({ steps: 30, peakDepth: 3, deps: ['b', 'a'] });
    const next = pass(store, chain);
    expect(next.read('c')).toEqual(list('c'));
    expect([next.evaluated, next.took()]).toEqual([[], 30]);
    // The array that `c` has paid for is free now, as it would be if the pass had evaluated it.
    next.read('a');
    expect(next.took()).toBe(30);
  });

  it('are evaluated where the pass has a value for one that they read: taking them would charge that one twice', () => {
    const store = new DocumentArrayStore();
    pass(store, chain).read('c');
    const next = pass(store, chain);
    next.read('a');
    next.read('c');
    expect([next.evaluated, next.took()]).toEqual([['b', 'c'], 30]);
  });

  it('are evaluated where one taken before has paid for an array that they read', () => {
    const store = new DocumentArrayStore();
    pass(store, chain).read('c');
    pass(store, chain).read('d');
    expect(store.get('d')).toMatchObject({ steps: 30 });
    const next = pass(store, chain);
    next.read('c');
    next.read('d');
    expect([next.evaluated, next.took()]).toEqual([['d'], 40]);
  });

  it('are evaluated where a limit would stop the pass, so that the limit is reached where it was', () => {
    const store = new DocumentArrayStore();
    pass(store, chain).read('c');
    const short = pass(store, chain, 25);
    expect(() => short.read('c')).toThrow('too many steps (limit 25)');
    expect(() => pass(store, chain, 1000, 2).read('c')).toThrow('nested too deeply (limit 2)');
  });

  it('are free once an array that reads them is taken, also where evaluating them would not fit any more (#894)', () => {
    const store = new DocumentArrayStore();
    for (const expected of [['a', 'b', 'c'], []]) {
      const { read, evaluated, took, budget } = pass(store, chain, 1000, 4);
      read('c');
      for (let i = 0; i < 4; i++) budget.enter();
      expect(read('b')).toEqual(list('b')); // it nests two levels, and none is left
      expect([evaluated, took()]).toEqual([expected, 30]);
    }
  });

  it('add no nesting to an array that reads them deeper than the one that paid for them', () => {
    const store = new DocumentArrayStore();
    pass(store, chain).read('c');
    for (const to of [new DocumentArrayStore(), store]) {
      const { read, budget, reuse } = pass(to, chain), build = reuse.start('x', budget);
      read('c');
      for (let i = 0; i < 2; i++) budget.enter();
      read('b');
      for (let i = 0; i < 2; i++) budget.leave();
      reuse.finish(build, list('x'), budget);
      expect(to.get('x')).toMatchObject({ steps: 30, peakDepth: 3 });
    }
  });
});

describe('what the store keeps', () => {
  it('leaves out an array that read one the pass had already, whose cost is not in full', () => {
    const store = new DocumentArrayStore(), first = pass(store, chain);
    first.read('a');
    first.read('c');
    expect(['a', 'b', 'c'].map(name => store.has(name))).toEqual([true, false, false]);
  });

  it('leaves out an array that read one which another had paid for', () => {
    const store = new DocumentArrayStore();
    pass(store, chain).read('c');
    const next = pass(store, chain);
    next.read('c');
    next.read('d');
    expect([next.evaluated, store.has('d')]).toEqual([['d'], false]);
  });

  it('keeps an array that reads one twice, first inside another', () => {
    const store = new DocumentArrayStore();
    pass(store, chain).read('d');
    expect(store.get('d')).toMatchObject({ steps: 30, deps: ['b', 'a'] });
  });

  it('leaves out an array that failed, and those around it', () => {
    const store = new DocumentArrayStore(), failing = pass(store, { ...chain, bad: ['a', 'missing'] });
    expect(() => failing.read('bad')).toThrow(TypeError);
    expect(['a', 'bad'].map(name => store.has(name))).toEqual([true, false]);
  });

  it('leaves out an array that it has no room for, and those that read it', () => {
    const store = new DocumentArrayStore(0);
    pass(store, chain).read('b');
    expect(['a', 'b'].map(name => store.has(name))).toEqual([false, false]);
  });
});

describe('the size of an array', () => {
  const shared = list(1, 2);
  it('counts a shared part once, and two bytes for each unit of text', () => {
    expect(plainArraySize(list(shared, shared, list('ab', 'é')), 100, 100)).toEqual({ elements: 7, bytes: 6 });
  });
  it('is unknown over a limit, and for records, whose fields may not be evaluated yet', () => {
    const record: Value = { names: () => [], cell: () => undefined };
    expect([plainArraySize(list(1, 2, 3), 2, 100), plainArraySize(list('abc'), 100, 5), plainArraySize(list(list(record)), 100, 100), plainArraySize(1, 1, 1)]).toEqual([undefined, undefined, undefined, undefined]);
  });
});

it('the store keeps what it has, up to its limits, until it is cleared', () => {
  const store = new DocumentArrayStore(5, 10);
  const entry: DocumentArrayEntry = { value: list(), steps: 1, work: 1, peakDepth: 1, deps: [], elements: 3, bytes: 4 };
  expect([store.set('a', entry), store.set('b', entry), store.set('c', { ...entry, elements: 1, bytes: 8 }), store.set('a', { ...entry, elements: 99 })]).toEqual([true, false, false, true]);
  expect([store.remaining(), store.remainingBytes(), store.get('a')]).toEqual([2, 6, entry]);
  store.clear();
  expect([store.has('a'), store.remaining(), store.remainingBytes()]).toEqual([false, 5, 10]);
});
