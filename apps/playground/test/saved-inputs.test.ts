// @vitest-environment jsdom
import type { InputValue } from '@vchernoy/calc';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSavedInputs } from '../src/saved-inputs';

const KEY = 'active-md.playground.inputs.v1:draft';
const say = vi.fn();
beforeEach(() => { say.mockClear(); localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); });
const create = () => createSavedInputs('draft', say);
const values = new Map<string, InputValue>([['x', 5], ['picks', [2, 1, 2]], ['p', { a: 1, name: 'b' }]]);

it('gives the values back for the same text only, also after a reload', () => {
  create().save('# One', values);
  const saved = create();
  expect(saved.of('# One')).toEqual(values);
  expect(saved.of('# Two')).toBeUndefined();
  expect(saved.exist()).toBe(true);
  expect(say).not.toHaveBeenCalled();
});

it('keeps each document apart', () => {
  create().save('# One', values);
  const other = createSavedInputs('queue-recovery', say);
  expect(other.exist()).toBe(false);
  other.save('# One', new Map([['x', 1]]));
  other.forget();
  expect(create().of('# One')).toEqual(values);
});

it('has nothing for a document without values', () => {
  const saved = create();
  expect(saved.exist()).toBe(false);
  expect(saved.of('')).toBeUndefined();
  saved.save('', new Map());
  expect(saved.exist()).toBe(true);
  expect(saved.of('')).toBeUndefined();
});

const entry = (rest: object) => {
  create().save('text', new Map([['x', 1]]));
  const { source } = JSON.parse(localStorage.getItem(KEY)!) as { source: string };
  localStorage.setItem(KEY, JSON.stringify({ source, ...rest }));
  return create().of('text');
};
it('drops malformed entries, and everything when the format is wrong', () => {
  expect(entry({ inputs: { x: 1, y: 'a', z: null, big: 1e400 } })).toEqual(new Map([['x', 1]]));
  expect(entry({ inputs: { x: 1 }, state: { v: 2, values: [['a', [1]], ['b', { t: 'new' }]] } })).toEqual(new Map<string, InputValue>([['x', 1], ['a', [1]]]));
  for (const rest of [{}, { inputs: null }, { inputs: [1] }, { inputs: { y: 'a' } }, { inputs: { x: 1 }, state: 1 }, { inputs: { x: 1 }, state: null },
    { inputs: { x: 1 }, state: { v: 3, values: [] } }, { inputs: { x: 1 }, state: { v: 2, values: [['x', [1]]] } }]) expect([rest, entry(rest)]).toEqual([rest, undefined]);
  for (const raw of ['', 'nonsense', 'null', '1', '{}']) {
    localStorage.setItem(KEY, raw);
    expect(create().of('text')).toBeUndefined();
  }
});

it('reads at most 2,000 values and 500,000 characters', () => {
  const numbers = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => ['v' + i, i]));
  expect(entry({ inputs: numbers(2000) })?.size).toBe(2000);
  expect(entry({ inputs: numbers(2001) })).toBeUndefined();
  expect(entry({ inputs: numbers(1999), state: { v: 2, values: [['a', [1]]] } })?.size).toBe(2000);
  expect(entry({ inputs: numbers(2000), state: { v: 2, values: [['a', [1]]] } })).toBeUndefined();
  const length = localStorage.getItem(KEY)!.length;
  expect(entry({ inputs: { x: 1 }, pad: 'p'.repeat(500_000 - length) })).toEqual(new Map([['x', 1]]));
  expect(entry({ inputs: { x: 1 }, pad: 'p'.repeat(500_000) })).toBeUndefined();
});

it.each([
  ['too long for the storage', new Map([['x'.repeat(500_000), 1]])],
  ['nested too deeply', new Map<string, InputValue>([['x', Array.from({ length: 300 }).reduce<InputValue>(inner => [inner] as InputValue, 1)]])],
])('says that values are %s, and keeps no older ones', (_, tooMuch) => {
  const saved = create();
  saved.save('text', values);
  saved.save('text', tooMuch);
  expect(say.mock.calls).toEqual([['Could not save these reader values for reload. You can still use them in this tab.']]);
  expect(saved.exist()).toBe(false);
});

it('says so when the storage is full, and has nothing when it is blocked', () => {
  const saved = create();
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
  saved.save('text', values);
  expect(say).toHaveBeenCalledOnce();
  full.mockRestore();
  saved.save('text', values);
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
  expect(saved.of('text')).toBeUndefined();
  expect(saved.exist()).toBe(false);
});

it('leaves the saved values alone while a shared link is open, and starts again with a new text', () => {
  create().save('text', values);
  const before = localStorage.getItem(KEY);
  const saved = create();
  saved.pause();
  saved.save('text', new Map([['x', 1]]));
  saved.forget();
  expect(saved.of('text')).toBeUndefined();
  expect(localStorage.getItem(KEY)).toBe(before);
  saved.restart();
  expect(localStorage.getItem(KEY)).toBeNull();
  saved.save('text', values);
  expect(saved.of('text')).toEqual(values);
});
