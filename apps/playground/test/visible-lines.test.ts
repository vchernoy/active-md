import { expect, it } from 'vitest';
import { visibleLines } from '../src/visible-lines';

/** The tops of lines with these heights, and the calls that asked for them. */
function textOf(heights: number[], padding = 0) {
  const tops = [padding];
  for (const height of heights) tops.push(tops.at(-1)! + height);
  const asked: number[] = [];
  return { asked, topOf: (line: number) => { asked.push(line); return tops[line]!; } };
}
const numbers = (lines: { number: number }[]) => lines.map(line => line.number);

it('gives the number, place and height of every line that fits', () => {
  expect(visibleLines(textOf([20, 60, 20], 16).topOf, 3, 0, 200)).toEqual([
    { number: 1, top: 16, height: 20 }, { number: 2, top: 36, height: 60 }, { number: 3, top: 96, height: 20 },
  ]);
});

it('gives the only line of an empty text', () => {
  expect(visibleLines(textOf([20], 16).topOf, 1, 0, 200)).toEqual([{ number: 1, top: 16, height: 20 }]);
});

it('places lines from the top of the visible part, so a line that starts above it has a negative place', () => {
  expect(visibleLines(textOf([20, 60, 20, 20]).topOf, 4, 50, 40)).toEqual([
    { number: 2, top: -30, height: 60 }, { number: 3, top: 30, height: 20 },
  ]);
});

it('leaves out a line that ends where the visible part starts, or starts where it ends', () => {
  const { topOf } = textOf(Array<number>(10).fill(20));
  expect(numbers(visibleLines(topOf, 10, 40, 60))).toEqual([3, 4, 5]);
  expect(numbers(visibleLines(topOf, 10, 39, 60))).toEqual([2, 3, 4, 5]);
  expect(numbers(visibleLines(topOf, 10, 41, 60))).toEqual([3, 4, 5, 6]);
});

it('gives no line below the text or inside the padding above it', () => {
  expect(visibleLines(textOf([20, 20]).topOf, 2, 40, 100)).toEqual([]);
  expect(visibleLines(textOf([20, 20], 16).topOf, 2, 0, 16)).toEqual([]);
});

it('draws at most 500 lines', () => {
  const { topOf } = textOf(Array<number>(2000).fill(1));
  const lines = visibleLines(topOf, 2000, 100, 1000);
  expect(lines).toHaveLength(500);
  expect([lines[0]!.number, lines.at(-1)!.number]).toEqual([101, 600]);
});

it('measures few of many lines', () => {
  const { asked, topOf } = textOf(Array<number>(20_000).fill(20));
  expect(numbers(visibleLines(topOf, 20_000, 200_000, 100))).toEqual([10_001, 10_002, 10_003, 10_004, 10_005]);
  // 15 steps of the search, two for each line, and one for the line below the last.
  expect(asked.length).toBeLessThanOrEqual(15 + 2 * 5 + 1);
});
