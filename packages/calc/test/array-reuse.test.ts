import { describe, expect, it } from 'vitest';
import { ArrayReuse } from '../src/array-reuse.js';
import { plainArraySize } from '../src/array-size.js';
import { Budget } from '../src/budget.js';
import { DocumentArrayStore, MAX_STORED_ARRAY_ELEMENTS } from '../src/document-array-store.js';
import { Evaluation } from '../src/evaluation.js';
import type { Expr } from '../src/types.js';
import type { Value } from '../src/values.js';

const exprs = new Map<string, Expr>();
/** The expression of the array `name`, by which the store knows its cost. */
function array(name: string): Expr {
  if (!exprs.has(name)) exprs.set(name, { kind: 'str', value: name, span: { block: 'main', start: 0, end: 0, line: 1, column: 1 } });
  return exprs.get(name)!;
}
const list = (...items: Value[]): Value => ({ items });
const record: Value = { names: () => [], cell: () => undefined };

/** A pass that reads arrays of `store`. Each array of `arrays` takes ten steps, one level down, and reads others first there. `form`: which expressions it has for them. */
function pass(store: DocumentArrayStore, arrays: Record<string, readonly string[]>, { max = 1000, nesting = 20, form = '' } = {}) {
  const budget = new Budget(max, nesting, false, false, store), cx = new Evaluation(() => undefined, budget), reuse = new ArrayReuse(store);
  const done = new Map<string, Value>(), evaluated: string[] = [];
  const read = (name: string): Value => {
    const expr = array(name + form), known = done.get(name);
    if (known) { reuse.read(name, expr, budget); return known; }
    let value = reuse.take(name, expr, cx);
    if (!value) {
      const build = reuse.start(budget);
      budget.enter();
      try {
        for (const other of arrays[name]!) read(other);
        budget.step(10);
      } catch (e) { reuse.fail(build); throw e; }
      finally { budget.leave(); }
      evaluated.push(name);
      reuse.finish(build, name, expr, value = name.startsWith('records') ? list(record) : list(name), budget);
    }
    done.set(name, value);
    return value;
  };
  return { read, evaluated, took: () => max - budget.own(), budget };
}
/** The steps and the nesting of an array in a pass that has paid for some others. */
function price(store: DocumentArrayStore, name: string, ...paid: string[]) {
  const found = store.price(name, array(name), new Set(paid));
  return found && [found.steps, found.peakDepth];
}

const chain = { a: [], b: ['a'], c: ['b'], d: ['b', 'a'], e: ['a', 'b'] };

describe('arrays of one pass in the next', () => {
  it('are taken with what they and the arrays they read cost', () => {
    const store = new DocumentArrayStore();
    pass(store, chain).read('c');
    const next = pass(store, chain);
    expect(next.read('c')).toEqual(list('c'));
    expect([next.evaluated, next.took()]).toEqual([[], 30]);
    // The array that `c` has paid for is free now, as it would be if the pass had evaluated it.
    next.read('a');
    expect(next.took()).toBe(30);
  });

  it('are taken without what the pass has evaluated or taken before', () => {
    const store = new DocumentArrayStore();
    for (const name of ['a', 'c', 'd']) pass(store, chain).read(name);
    for (const [names, steps] of [[['a', 'c'], 30], [['c', 'd'], 40], [['a', 'b', 'd'], 30]] as const) {
      const next = pass(store, chain);
      names.forEach(next.read);
      expect([next.evaluated, next.took()]).toEqual([[], steps]);
    }
  });

  it('are evaluated where a limit would stop the pass, so that the limit is reached where it was', () => {
    const store = new DocumentArrayStore();
    pass(store, chain).read('c');
    expect(() => pass(store, chain, { max: 25 }).read('c')).toThrow('too many steps (limit 25)');
    expect(() => pass(store, chain, { nesting: 2 }).read('c')).toThrow('nested too deeply (limit 2)');
    expect([pass(store, chain, { max: 30, nesting: 3 }).read('c')]).toEqual([list('c')]);
  });

  it('are free once an array that reads them is taken, also where evaluating them would not fit any more (#894)', () => {
    const store = new DocumentArrayStore();
    for (const expected of [['a', 'b', 'c'], []]) {
      const { read, evaluated, took, budget } = pass(store, chain, { nesting: 4 });
      read('c');
      for (let i = 0; i < 4; i++) budget.enter();
      expect(read('b')).toEqual(list('b')); // it nests two levels, and none is left
      expect([evaluated, took()]).toEqual([expected, 30]);
    }
  });

  it('are evaluated by an expression whose cost the store does not know yet (#925)', () => {
    const store = new DocumentArrayStore();
    pass(store, chain).read('b');
    for (const expected of [['a', 'b'], []]) {
      const other = pass(store, chain, { form: ' as written' });
      other.read('b');
      expect([other.evaluated, other.took()]).toEqual([expected, 20]);
    }
    // The value is the same one, and is kept once.
    expect(MAX_STORED_ARRAY_ELEMENTS - store.remaining()).toBe(2);
  });
});

describe('the price of an array', () => {
  const store = new DocumentArrayStore();
  for (const name of ['d', 'e', 'c']) pass(store, chain).read(name);

  it('has the nesting of each array that it reads where it reads it first', () => {
    expect(['a', 'b', 'c', 'd', 'e'].map(name => price(store, name))).toEqual([[10, 1], [20, 2], [30, 3], [30, 3], [30, 2]]);
  });

  it('leaves out what is paid for', () => {
    expect([price(store, 'c', 'a'), price(store, 'c', 'b', 'a'), price(store, 'd', 'a'), price(store, 'd', 'b', 'a')]).toEqual([[20, 2], [10, 1], [20, 2], [10, 1]]);
    expect(price(store, 'c')).toEqual([30, 3]);
  });

  it('is its own also when it was evaluated after the arrays that it reads, or after others that read these', () => {
    for (const before of [['a'], ['b'], ['c'], ['e', 'c']]) {
      const other = new DocumentArrayStore(), { read } = pass(other, chain);
      [...before, 'd'].forEach(read);
      expect(price(other, 'd')).toEqual([30, 3]);
      // And when these came from the store.
      const third = pass(other, { ...chain, f: ['b', 'd'] });
      [...before, 'f'].forEach(third.read);
      expect(price(other, 'f')).toEqual([40, 3]);
    }
  });

  it('is not known while that of an array that it reads is not', () => {
    const other = new DocumentArrayStore();
    other.setCost(array('c'), { steps: 1, work: 1, peakDepth: 1, reads: [{ key: 'b', expr: array('b'), depth: 1 }] });
    expect([price(other, 'c'), price(other, 'c', 'b'), price(other, 'a')]).toEqual([undefined, [1, 1], undefined]);
  });
});

describe('what the store keeps', () => {
  it('leaves out an array that failed, and those around it; the pass goes on', () => {
    const store = new DocumentArrayStore(), failing = pass(store, { ...chain, bad: ['a', 'missing'] });
    expect(() => failing.read('bad')).toThrow(TypeError);
    expect(['a', 'bad'].map(name => store.has(name))).toEqual([true, false]);
    failing.read('c');
    expect(price(store, 'c')).toEqual([30, 3]);
  });

  it('leaves out an array that it has no room for, and those that read it', () => {
    const store = new DocumentArrayStore(0);
    pass(store, chain).read('b');
    expect(['a', 'b'].map(name => [store.has(name), price(store, name)])).toEqual([[false, undefined], [false, undefined]]);
  });

  it('leaves out an array of records and those that read it: their fields take steps where they are read first', () => {
    const store = new DocumentArrayStore(), arrays = { ...chain, records: ['a'], b: ['records'], c: ['records', 'a'], d: ['c'] };
    const { read, took } = pass(store, arrays);
    ['b', 'c', 'd'].forEach(read);
    expect([took(), ...['a', 'records', 'b', 'c', 'd'].map(name => store.has(name))]).toEqual([50, true, false, false, false, false]);
  });
});

describe('the size of an array', () => {
  const shared = list(1, 2);
  it('counts a shared part once, and two bytes for each unit of text', () => {
    expect(plainArraySize(list(shared, shared, list('ab', 'é')), 100, 100)).toEqual({ elements: 7, bytes: 6 });
  });
  it('is unknown over a limit, and for records, whose fields may not be evaluated yet', () => {
    expect([plainArraySize(list(1, 2, 3), 2, 100), plainArraySize(list('abc'), 100, 5), plainArraySize(list(list(record)), 100, 100), plainArraySize(1, 1, 1)]).toEqual([undefined, undefined, undefined, undefined]);
  });
});

it('the store keeps the values and the costs that it has, up to its limits, until it is cleared', () => {
  const store = new DocumentArrayStore(5, 10);
  expect([store.set('a', list(1, 2, 'ab')), store.set('b', list(1, 2, 3)), store.set('c', list('abcd')), store.set('a', list(1))]).toEqual([true, false, false, true]);
  const cost = { steps: 1, work: 1, peakDepth: 1, reads: [] };
  store.setCost(array('a'), cost);
  expect([store.remaining(), store.remainingBytes(), store.get('a'), store.cost(array('a')), price(store, 'a')]).toEqual([2, 6, list(1, 2, 'ab'), cost, [1, 1]]);
  store.clear();
  expect([store.has('a'), store.cost(array('a')), price(store, 'a'), store.remaining(), store.remainingBytes()]).toEqual([false, undefined, undefined, 5, 10]);
});
