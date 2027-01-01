import { createSession, parse } from '@vchernoy/calc';
import { expect, it } from 'vitest';
import { drawSeed, seedBounds, seedFits } from '../src/quiz-seed.js';

const session = (text: string) => createSession(parse([{ id: 'c', text }]));

it("takes a seed input's declared range within calc's seeds", () => {
  expect(seedBounds(session('input s = 2 in 1..5'), 's')).toEqual({ min: 1, size: 5 });
  expect(seedBounds(session('input s = 2 in -3..5'), 's')).toEqual({ min: 0, size: 6 });
  expect(seedBounds(session('input s = 2'), 's')).toEqual({ min: 0, size: 4294967296 });
  expect(seedBounds(session('input s = -2 in -3..-1'), 's')).toBeUndefined();
  expect(seedBounds(session('input s = 2'), 'other')).toBeUndefined();
});

it('draws every seed but the last one on a retake, each as likely', () => {
  const bounds = { min: 1, size: 5 };
  const draws = [0, 1, 2, 3].map(offset => drawSeed(size => { expect(size).toBe(4); return offset; }, bounds, 3));
  expect(draws).toEqual([1, 2, 4, 5]);
  // The only seed there is, or a last one from outside the range, leaves the whole range.
  expect(drawSeed(size => size - 1, { min: 4, size: 1 }, 4)).toBe(4);
  expect(drawSeed(size => size - 1, bounds, 9)).toBe(5);
});

it('fails the draw when the source does not give a whole number in range', () => {
  const bounds = { min: 0, size: 10 };
  for (const value of [undefined, -1, 10, 1.5, NaN]) expect(drawSeed(() => value, bounds)).toBeUndefined();
  expect(drawSeed(() => { throw new Error('no entropy'); }, bounds)).toBeUndefined();
});

it('knows which saved seeds the range allows', () => {
  const bounds = { min: 1, size: 5 };
  expect([0, 1, 5, 6, 2.5].map(value => seedFits(bounds, value))).toEqual([false, true, true, false, false]);
});
