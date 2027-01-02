import { describe, expect, it } from 'vitest';
import { denseLength, InvalidModule, ownValue, recordKeys } from '../src/plain-data.js';

const problem = (f: () => unknown): string => {
  try { f(); } catch (e) { if (e instanceof InvalidModule) return e.message; throw e; }
  return 'none';
};
const never = () => { throw new Error('the code of the host ran'); };
/** A Proxy and the names of the traps that reads of it run. */
const watched = <T extends object>(target: T): [T, string[]] => {
  const reads: string[] = [];
  return [new Proxy(target, new Proxy({}, { get: (_, trap) => { reads.push(String(trap)); return undefined; } })), reads];
};

describe('ownValue', () => {
  it('gives an own enumerable data property, whatever it holds', () => {
    expect(ownValue({ a: undefined }, 'a')).toBeUndefined();
    expect(ownValue([7], 0)).toBe(7);
    expect(ownValue({ ['__proto__']: 1 }, '__proto__')).toBe(1);
  });

  it('refuses everything else without running it', () => {
    const own = 'expected an own data property';
    expect(problem(() => ownValue({}, 'a'))).toBe(own);
    expect(problem(() => ownValue({}, 'toString'))).toBe(own);
    expect(problem(() => ownValue({}, '__proto__'))).toBe(own);
    expect(problem(() => ownValue([1, , 3], 1))).toBe(own);
    expect(problem(() => ownValue([1], 'length'))).toBe(own);
    expect(problem(() => ownValue({ get a() { return never(); } }, 'a'))).toBe(own);
    expect(problem(() => ownValue(Object.defineProperty({}, 'a', { value: 1 }), 'a'))).toBe(own);
  });

  it('reads the property once', () => {
    const [record, reads] = watched({ a: 1 });
    expect(ownValue(record, 'a')).toBe(1);
    expect(reads).toEqual(['getOwnPropertyDescriptor']);
  });
});

describe('recordKeys', () => {
  it('gives every own key, for the caller to check', () => {
    const symbol = Symbol('s');
    const record = Object.defineProperty({ b: 1, a: 2, [symbol]: 3, get c() { return never(); } }, 'hidden', { value: 4 });
    expect(recordKeys(record)).toEqual(['b', 'a', 'c', 'hidden', symbol]);
    expect(recordKeys(Object.assign(Object.create(null), { a: 1 }))).toEqual(['a']);
  });

  it('refuses what is no plain record', () => {
    for (const value of [new Date(0), new Map(), [1], new (class { a = 1; })(), Object.create({ a: 1 })]) expect(problem(() => recordKeys(value))).toBe('expected a plain record');
  });

  it('takes 1 to 64 fields', () => {
    const fields = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`f${i}`, i]));
    expect(recordKeys(fields(64))).toHaveLength(64);
    for (const n of [0, 65]) expect(problem(() => recordKeys(fields(n)))).toBe('expected 1 to 64 record fields');
  });

  it('looks at the prototype first and at the keys once', () => {
    const [record, reads] = watched({ a: 1 });
    recordKeys(record);
    expect(reads).toEqual(['getPrototypeOf', 'ownKeys']);
  });
});

describe('denseLength', () => {
  const refused = 'expected a dense array with 1 to 10000 elements';

  it('gives the length of an array without holes', () => {
    expect(denseLength([0])).toBe(1);
    expect(denseLength(Array(10_000).fill(0))).toBe(10_000);
  });

  it('refuses holes, other properties, and an array that is empty or too long', () => {
    for (const array of [[], [1, , 3], Array(3), Object.assign([1], { a: 1 }), Object.assign([1], { [Symbol('s')]: 1 }), Array(10_001).fill(0)]) expect(problem(() => denseLength(array))).toBe(refused);
  });

  it('leaves a hole that another property makes up for to ownValue', () => {
    const array = Object.assign([1, , 3], { a: 1 });
    expect(denseLength(array)).toBe(3);
    expect(problem(() => ownValue(array, 1))).toBe('expected an own data property');
  });

  it('does not read the keys of an array that is too long', () => {
    const [long, longReads] = watched(Array(2 ** 32 - 1));
    expect(problem(() => denseLength(long))).toBe(refused);
    expect(longReads).toEqual(['get']);
    const [short, shortReads] = watched([1, 2]);
    denseLength(short);
    expect(shortReads).toEqual(['get', 'ownKeys']);
  });
});
