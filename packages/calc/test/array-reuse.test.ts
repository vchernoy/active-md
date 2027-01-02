import { describe, expect, it } from 'vitest';
import { ArrayReuse, plainSize } from '../src/array-reuse.js';
import { Budget } from '../src/budget.js';
import { DocumentArrayStore, type DocumentArrayEntry } from '../src/document-array-store.js';
import type { Expr } from '../src/types.js';
import type { Value } from '../src/values.js';

const exprs = new Map<string, Expr>();
/** The expression of the array `name`, by which the store knows it. */
function array(name: string): Expr {
  if (!exprs.has(name)) exprs.set(name, { kind: 'str', value: name, span: { block: 'main', start: 0, end: 0, line: 1, column: 1 } });
  return exprs.get(name)!;
}
const list = (...items: Value[]): Value => ({ items });

/** A pass that reads arrays of `store`. Each array of `arrays` takes ten steps, and reads others first. */
function pass(store: DocumentArrayStore, arrays: Record<string, readonly string[]>, max = 1000, nesting = 20) {
  const budget = new Budget(max, nesting, false, false, store), done = new Map<string, Value>(), reuse = new ArrayReuse(store);
  const evaluated: string[] = [];
  const read = (name: string): Value => {
    const known = done.get(name);
    if (known) { reuse.again(array(name)); return known; }
    let value = reuse.take(array(name), budget);
    if (!value) {
      const build = reuse.start(array(name), budget);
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
    expect(store.get(array('c'))).toMatchObject({ steps: 30, peakDepth: 3, deps: [array('b'), array('a')] });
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
    expect(store.get(array('d'))).toMatchObject({ steps: 30 });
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
      const { read, budget, reuse } = pass(to, chain), build = reuse.start(array('x'), budget);
      read('c');
      for (let i = 0; i < 2; i++) budget.enter();
      read('b');
      for (let i = 0; i < 2; i++) budget.leave();
      reuse.finish(build, list('x'), budget);
      expect(to.get(array('x'))).toMatchObject({ steps: 30, peakDepth: 3 });
    }
  });
});

describe('folds that several arrays read (#925)', () => {
  const key = {};
  const state: Value = { names: () => ['p', 'n'], cell: name => ({ expr: array(name), frame: undefined, value: name === 'p' ? list(1, 2) : 3 }) };
  /** A pass over `arrays`. Each takes one step, after the 50 of the fold where the pass hasn't run that; `all` reads `x` and `y` instead. */
  function passOver(store: DocumentArrayStore, ...arrays: string[]) {
    const budget = new Budget(1000, 20, false, false, store), reuse = new ArrayReuse(store), done = new Set<string>();
    let ran = 0, known: Value | undefined;
    const fold = () => {
      if (known) return reuse.again(key);
      if ((known = reuse.free(key))) return;
      budget.step(50);
      ran++;
      reuse.ran(key, known = state);
    };
    const read = (name: string): void => {
      if (done.has(name)) return reuse.again(array(name));
      if (!reuse.take(array(name), budget)) {
        const build = reuse.start(array(name), budget);
        if (name === 'all') { read('x'); read('y'); } else fold();
        budget.step();
        reuse.finish(build, list(name), budget);
      }
      done.add(name);
    };
    arrays.forEach(read);
    return { ran, took: 1000 - budget.own() };
  }

  it('come with an array that ran them, and are free from then on', () => {
    const store = new DocumentArrayStore();
    expect(passOver(store, 'x', 'y')).toEqual({ ran: 1, took: 52 });
    expect(store.get(array('x'))).toMatchObject({ steps: 51, deps: [key] });
    expect(passOver(store, 'x', 'y')).toEqual({ ran: 0, took: 52 });
  });

  it('are in the cost of each array that reads them, also where another one had run them', () => {
    const store = new DocumentArrayStore();
    passOver(store, 'x', 'y');
    expect(store.get(array('y'))).toBeUndefined();
    expect(passOver(store, 'y')).toEqual({ ran: 1, took: 51 });
    // Now both are kept. Taking the second one too would charge the fold twice.
    expect(passOver(store, 'y', 'x')).toEqual({ ran: 0, took: 52 });
  });

  it('are in the cost of an array that reads several of these arrays once', () => {
    const store = new DocumentArrayStore();
    expect(passOver(store, 'all')).toEqual({ ran: 1, took: 53 });
    expect(store.get(array('all'))).toMatchObject({ steps: 53, deps: [array('x'), key, array('y')] });
    expect(passOver(store, 'all', 'x', 'y')).toEqual({ ran: 0, took: 53 });
    // `y` is kept only as a part of `all`: on its own, it costs the fold too.
    for (const ran of [1, 0]) expect(passOver(store, 'y')).toEqual({ ran, took: 51 });
  });

  it('are parts of an array also where the one inside it that ran them read something before', () => {
    const store = new DocumentArrayStore(), budget = new Budget(1000, 20, false, false, store), reuse = new ArrayReuse(store);
    const outer = reuse.start(array('outer'), budget);
    reuse.finish(reuse.start(array('first'), budget), list('first'), budget);
    const inner = reuse.start(array('inner'), budget);
    reuse.again(array('first'));
    reuse.ran(key, state);
    reuse.finish(inner, list('inner'), budget);
    reuse.finish(outer, list('outer'), budget);
    expect(store.get(array('outer'))?.deps).toEqual([array('first'), array('inner'), key]);
    expect([store.get(array('inner')), store.value(array('inner')), store.value(key)]).toEqual([undefined, list('inner'), state]);
  });

  it('take room in the store; an array is left out when there is none for its fold', () => {
    const store = new DocumentArrayStore(5);
    passOver(store, 'x');
    // One element of `x`; the two fields of the state and the two elements in it.
    expect([store.has(array('x')), store.has(key), store.remaining()]).toEqual([true, true, 0]);
    store.clear();
    expect([store.has(array('x')), store.has(key), store.remaining()]).toEqual([false, false, 5]);
    const small = new DocumentArrayStore(3);
    passOver(small, 'x');
    expect([small.has(array('x')), small.has(key), small.remaining()]).toEqual([false, false, 3]);
  });
});

describe('what the store keeps', () => {
  it('leaves out an array that read one the pass had already, whose cost is not in full', () => {
    const store = new DocumentArrayStore(), first = pass(store, chain);
    first.read('a');
    first.read('c');
    expect(['a', 'b', 'c'].map(name => store.has(array(name)))).toEqual([true, false, false]);
  });

  it('leaves out an array that read one which another had paid for', () => {
    const store = new DocumentArrayStore();
    pass(store, chain).read('c');
    const next = pass(store, chain);
    next.read('c');
    next.read('d');
    expect([next.evaluated, store.has(array('d'))]).toEqual([['d'], false]);
  });

  it('keeps an array that reads one twice, first inside another', () => {
    const store = new DocumentArrayStore();
    pass(store, chain).read('d');
    expect(store.get(array('d'))).toMatchObject({ steps: 30, deps: [array('b'), array('a')] });
  });

  it('leaves out an array that failed, and those around it', () => {
    const store = new DocumentArrayStore(), failing = pass(store, { ...chain, bad: ['a', 'missing'] });
    expect(() => failing.read('bad')).toThrow(TypeError);
    expect(['a', 'bad'].map(name => store.has(array(name)))).toEqual([true, false]);
  });

  it('leaves out an array that has a value though one inside it failed', () => {
    const store = new DocumentArrayStore(), budget = new Budget(1000, 20, false, false, store), reuse = new ArrayReuse(store);
    const outer = reuse.start(array('outer'), budget);
    reuse.fail(reuse.start(array('inner'), budget), budget);
    reuse.finish(outer, list('outer'), budget);
    expect(store.has(array('outer'))).toBe(false);
  });

  it('leaves out an array that it has no room for, and those that read it', () => {
    const store = new DocumentArrayStore(0);
    pass(store, chain).read('b');
    expect(['a', 'b'].map(name => store.has(array(name)))).toEqual([false, false]);
  });
});

describe('the size of an array', () => {
  const shared = list(1, 2);
  it('counts a shared part once, and two bytes for each unit of text', () => {
    expect(plainSize(list(shared, shared, list('ab', 'é')), 100, 100)).toEqual({ elements: 7, bytes: 6 });
  });
  it('is unknown over a limit, and for records, whose fields may not be evaluated yet', () => {
    const record: Value = { names: () => [], cell: () => undefined };
    expect([plainSize(list(1, 2, 3), 2, 100), plainSize(list('abc'), 100, 5), plainSize(list(list(record)), 100, 100), plainSize(1, 1, 1)]).toEqual([undefined, undefined, undefined, undefined]);
  });
});

it('the store keeps what it has, up to its limits, until it is cleared', () => {
  const store = new DocumentArrayStore(5, 10);
  const entry: DocumentArrayEntry = { value: list(), steps: 1, work: 1, peakDepth: 1, deps: [], elements: 3, bytes: 4 };
  expect([store.set(array('a'), entry), store.set(array('b'), entry), store.set(array('c'), { ...entry, elements: 1, bytes: 8 }), store.set(array('a'), { ...entry, elements: 99 })]).toEqual([true, false, false, true]);
  expect([store.remaining(), store.remainingBytes(), store.get(array('a'))]).toEqual([2, 6, entry]);
  store.clear();
  expect([store.has(array('a')), store.remaining(), store.remainingBytes()]).toEqual([false, 5, 10]);
});
