import { expect, it } from 'vitest';
import { Kept } from '../src/missing-kept.js';

it('keeps what the document finds, and drops what one expression finds', () => {
  const kept = new Kept(), a = kept.table<string, number>(), b = kept.table<string, number>();
  a.set('x', 1);
  const seen = kept.apart(() => {
    a.set('y', 2);
    b.set('x', 3);
    return [a.get('x'), a.get('y'), b.get('x')];
  });
  expect(seen).toEqual([1, 2, 3]);
  expect([a.get('x'), a.get('y'), b.get('x')]).toEqual([1, undefined, undefined]);
  a.set('y', 4);
  expect(a.get('y')).toBe(4);
});

it('drops what an expression finds when it fails too', () => {
  const kept = new Kept(), a = kept.table<string, number>();
  expect(() => kept.apart(() => { a.set('x', 1); throw new Error('stopped'); })).toThrow('stopped');
  expect(a.get('x')).toBeUndefined();
  a.set('x', 2);
  expect(kept.apart(() => a.get('x'))).toBe(2);
});

it('gives each function and field a number, and never the same one to another', () => {
  const kept = new Kept(), x = kept.numberOf('x');
  const inside = kept.apart(() => [kept.numberOf('x'), kept.numberOf('y')]);
  expect(inside[0]).toBe(x);
  // `y` is forgotten with its layer. What its number was used for could still be there, so the number isn't used again.
  const again = kept.numberOf('z');
  expect(new Set([x, inside[1], again]).size).toBe(3);
  expect(kept.numberOf('z')).toBe(again);
});

it('can be emptied', () => {
  const kept = new Kept(), a = kept.table<string, number>(), x = kept.numberOf('x');
  a.set('x', 1);
  kept.clear();
  expect(a.get('x')).toBeUndefined();
  expect(kept.numberOf('x')).not.toBe(x);
});
