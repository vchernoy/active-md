import { describe, expect, it } from 'vitest';
import { createDatasetWriter } from '../src/dataset-writer.js';
import { createModuleWriter } from '../src/module-writer.js';
import { InvalidModule } from '../src/plain-data.js';

const setup = (limit = 1e7, maxDepth = 200) => {
  const out = createModuleWriter(limit), write = createDatasetWriter(out, { maxDepth });
  /** The text written for a dataset, or why it is refused. */
  return (data: unknown): string => {
    try { write(data); } catch (e) { if (e instanceof InvalidModule) return `refused: ${e.message}`; throw e; }
    return out.take();
  };
};
const written = (data: unknown, limit?: number, maxDepth?: number) => setup(limit, maxDepth)(data);

it('writes a definition for each field, and exports them', () => {
  expect(written({ n: -1.5, big: 1e21, zero: -0, text: 'a "b"\n}', list: [1, 2], rows: [{ a: 1, b: 'x' }], deep: { c: { d: [[3]] } } })).toBe([
    'n=-1.5', 'big=1e+21', 'zero=0', 'text="a \\"b\\"\\n}"', 'list=[1,2]', 'rows=[{a:1,b:"x"}]', 'deep={c:{d:[[3]]}}', 'export {n,big,zero,text,list,rows,deep}',
  ].join('\n'));
});

describe('refuses', () => {
  it.each([null, undefined, 1, 'a', [1], () => 1])('%j, which is no record', data => {
    expect(written(data)).toBe('refused: expected a dataset record');
  });

  it.each([NaN, Infinity, null, undefined, true, 5n, Symbol('s'), () => 1, '\uD800', 'я'.repeat(2049)])('the value %s', x => {
    expect(written({ x })).toBe('refused: expected finite numbers, valid text, arrays or records');
    expect(written({ x: [{ y: x }] })).toBe('refused: expected finite numbers, valid text, arrays or records');
  });

  it('names that Calc does not have, in every record', () => {
    const problem = 'refused: expected a Calc identifier within the source limit';
    for (const data of [{ 'a b': 1 }, { [Symbol('a')]: 1 }, { x: { 'a:1}\ninput y': 1 } }]) expect(written(data)).toBe(problem);
  });

  it('a hidden property, a record without fields and an array without elements', () => {
    expect(written(Object.defineProperty({ a: 1 }, 'b', { value: 1 }))).toBe('refused: expected an own data property');
    expect(written({ x: {} })).toBe('refused: expected 1 to 64 record fields');
    expect(written({ x: [] })).toBe('refused: expected a dense array with 1 to 10000 elements');
  });
});

it('ends at the nesting of the limits, and never deeper than Calc reads by default', () => {
  const nested = (depth: number): unknown => (depth ? [nested(depth - 1)] : 1);
  const problem = 'refused: dataset exceeds the item or nesting limit';
  expect(written({ x: nested(2) }, undefined, 3)).toBe('x=[[1]]\nexport {x}');
  expect(written({ x: nested(3) }, undefined, 3)).toBe(problem);
  expect(written({ x: nested(199) }, undefined, 1e6)).toMatch(/^x=\[/);
  expect(written({ x: nested(200) }, undefined, 1e6)).toBe(problem);
  const cycle: unknown[] = [];
  cycle.push(cycle);
  expect(written({ cycle })).toBe(problem);
});

it('counts the items of all datasets together', () => {
  const write = setup();
  const items = (n: number) => ({ x: Array(n - 1).fill(1) }); // the array is an item too
  for (let i = 0; i < 9; i++) write(items(10_000));
  expect(write(items(9_999))).toMatch(/^x=\[1,/);
  expect(write({ x: 1 })).toMatch(/^x=1/);
  expect(write({ x: 1 })).toBe('refused: dataset exceeds the item or nesting limit');
});

it('reads no further than the source limit', () => {
  /** What is read of a dataset when only this text has room. */
  const readsWithin = (text: string): string[] => {
    const reads: string[] = [];
    const watch = (target: object): object => new Proxy(target, {
      getOwnPropertyDescriptor: (t, key) => { reads.push(String(key)); return Reflect.getOwnPropertyDescriptor(t, key); },
      ownKeys: t => { reads.push('keys'); return Reflect.ownKeys(t); },
    });
    const data = watch({ a: watch([10, 20]), b: watch({ c: 1 }) });
    expect(written(data, text.length)).toBe('refused: modules exceed the Calc source limit');
    return reads;
  };
  expect(readsWithin('a=')).toEqual(['keys', 'a', 'keys']);
  expect(readsWithin('a=[10')).toEqual(['keys', 'a', 'keys', '0']);
  expect(readsWithin('a=[10,')).toEqual(['keys', 'a', 'keys', '0', '1']);
  const array = ['keys', 'a', 'keys', '0', '1'];
  expect(readsWithin('a=[10,20]\nb=')).toEqual([...array, 'b']);
  expect(readsWithin('a=[10,20]\nb={c')).toEqual([...array, 'b', 'keys']);
  expect(readsWithin('a=[10,20]\nb={c:')).toEqual([...array, 'b', 'keys', 'c']);
});
