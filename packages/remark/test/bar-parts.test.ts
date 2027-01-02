import { describe, expect, it } from 'vitest';
import { barScale } from '../src/bar-scale.js';
import { barLayout } from '../src/bar-layout.js';
import { barState } from '../src/bar-state.js';
import { barTextHidden, barTexts } from '../src/bar-texts.js';
import { colorOf, parseSliceColor, sliceColor } from '../src/chart-colors.js';
import { itemValues } from '../src/chart-values.js';
import type { NumberResult } from '../src/number-results.js';
import { round2, round3, round4 } from '../src/rounding.js';
import { stackLayout } from '../src/stack-layout.js';
import { stackState } from '../src/stack-state.js';
import { stackTexts } from '../src/stack-texts.js';

const value = (v: number): NumberResult => ({ kind: 'value', value: v });
const none: NumberResult = { kind: 'none' };
const error: NumberResult = { kind: 'error', message: 'division by zero' };

describe('the values of a chart', () => {
  const read = (results: NumberResult[], hidden: number[] = []) => itemValues(results, i => !hidden.includes(i), 'bar', v => (v > 9 ? `${v} is too much` : undefined));

  it('are 0 for a hidden item, which is not checked, and for a missing number', () => {
    expect(read([value(1), none, value(-2)])).toEqual({ values: [1, 0, -2], missing: [false, true, false] });
    expect(read([error, none, value(10), value(NaN), value(3)], [0, 1, 2, 3])).toEqual({ values: [0, 0, 0, 0, 3], missing: [false, false, false, false, false] });
  });

  it('give the first item that can\'t be drawn', () => {
    expect(read([value(1), error, value(NaN)])).toEqual({ index: 1, message: 'division by zero' });
    expect(read([none, value(Infinity), error])).toEqual({ index: 1, message: 'a bar value must be a finite number' });
    expect(read([value(9), value(10), error])).toEqual({ index: 1, message: '10 is too much' });
  });
});

describe('the color of an item', () => {
  it('is its own if it is one of the 8, else that of its place', () => {
    expect([undefined, 1, 8, 0, 9, 1.5, NaN].map(raw => colorOf(raw, 4))).toEqual([4, 1, 8, 4, 4, 4, 4]);
    expect([sliceColor(0), sliceColor(7), sliceColor(8), sliceColor(8, 3)]).toEqual([1, 8, 1, 3]);
  });

  it('is read from one or two digits', () => {
    expect([' 3 ', '08'].map(raw => parseSliceColor(raw))).toEqual([3, 8]);
    for (const raw of ['', '0', '9', '008', '1.5', '-1']) expect(parseSliceColor(raw, 'range')).toBe('range color must be a whole number from 1 to 8');
  });
});

it('rounds a coordinate to 2, 3 or 4 decimals, never to -0', () => {
  expect([round2(1.23456), round3(1.23456), round4(1.23456)]).toEqual([1.23, 1.235, 1.2346]);
  expect([round2, round3, round4].map(round => round(-1e-9))).toEqual([0, 0, 0]);
});

describe('the scale of bars', () => {
  it('goes from the lowest stack to the highest', () => {
    const scale = barScale([[1, 3, -1], [2, -4]])!;
    expect(scale.stacks).toEqual([[0.25, 0.75, -0.25], [0.5, -1]]);
    // From -4 to 4 in values, so from -1 to 1 in parts of the largest.
    expect([-1, 0, 0.5, 1].map(scale.at)).toEqual([0, 0.5, 0.75, 1]);
    // What is beyond an end is at it.
    expect([-2, 2].map(scale.at)).toEqual([0, 1]);
    expect(scale.zero).toBe(0.5);
  });

  it('has no zero line when nothing is below 0, and contains 0 when everything is', () => {
    expect(barScale([[2], [4]])).not.toHaveProperty('zero');
    expect(barScale([[-2], [-4]])).toMatchObject({ zero: 1 });
  });

  it('ends at max, beyond which everything is at the end', () => {
    const scale = barScale([[5, 20]], 10)!;
    expect(scale.stacks).toEqual([[0.5, 1]]);
    expect([0.5, 1, 1.5].map(scale.at)).toEqual([0.5, 1, 1]);
    // A max that is not above 0 counts as none.
    expect(barScale([[5, 20]], 0)!.stacks).toEqual([[0.25, 1]]);
  });

  it('is missing without anything to draw', () => {
    for (const stacks of [[], [[]], [[0, -0]], [[NaN]], [[Infinity]]]) expect(barScale(stacks)).toBeUndefined();
    expect(barScale([[0]], Infinity)).toBeUndefined();
    expect(barScale([[0]], 5)).toMatchObject({ stacks: [[0]] });
    // Infinity is cut at max like any other value.
    expect(barScale([[Infinity]], 5)).toMatchObject({ stacks: [[1]] });
  });

  it('keeps sums near the numeric limit finite', () => {
    const scale = barScale([[1.7e308, 1.7e308], [5e-324, -1.7e308]])!;
    expect([scale.at(2), scale.at(-1), scale.zero]).toEqual([1, 0, 0.3333]);
  });
});

describe('the layout of bars', () => {
  it('grows a sliver away from 0, and keeps it inside the row', () => {
    // From -1 to 1, so 0 is in the middle.
    expect(barLayout([1, -1, 1e-6, -1e-6])).toEqual({ zero: 0.5, bars: [{ x: 0.5, width: 0.5 }, { x: 0, width: 0.5 }, { x: 0.5, width: 0.005 }, { x: 0.495, width: 0.005 }] });
    // With 0 almost at an end, there is no room on its other side.
    expect(barLayout([1e6, -1]).bars[1]).toEqual({ x: 0, width: 0.005 });
    expect(barLayout([-1e6, 1]).bars[1]).toEqual({ x: 0.995, width: 0.005 });
  });

  it('is empty without a scale, also for a bar that isn\'t 0', () => {
    expect(barLayout([0, Infinity])).toEqual({ bars: [{ x: 0, width: 0 }, { x: 0, width: 0 }] });
    expect(barLayout([])).toEqual({ bars: [] });
  });
});

describe('the layout of stacks', () => {
  const all = (values: number[][]) => values.map(row => row.map(() => true));

  it('leaves no gap between segments whose ends are rounded', () => {
    const thirds = [[1, 1, 1]];
    for (const stack of ['sum', 'percent'] as const) {
      expect(stackLayout(thirds, all(thirds), stack)).toEqual({ bars: [[{ segment: 0, x: 0, width: 0.3333 }, { segment: 1, x: 0.3333, width: 0.3334 }, { segment: 2, x: 0.6667, width: 0.3333 }]] });
    }
  });

  it('draws nothing for a bar without a share, or for one that the flags don\'t name', () => {
    expect(stackLayout([[0, 0], [1, 1], [2, 2]], [[true, true], [true]], 'percent')).toEqual({ bars: [[], [{ segment: 0, x: 0, width: 1 }], []] });
    expect(stackLayout([[0]], [[true]], 'sum')).toEqual({ bars: [[]] });
    expect(stackLayout([[0]], [[true]], 'sum', 5)).toEqual({ bars: [[]] });
  });
});

describe('the states and texts of bars', () => {
  const auto = { kind: 'auto' } as const;

  it('know the bars without a number (#547)', () => {
    const state = barState([value(2), none, none], [true, true, false]);
    expect(state).toEqual({ kind: 'ok', values: [2, 0, 0], missing: [false, true, false] });
    expect(barTexts(state, 3, auto, 'en-US', [true, true, false])).toEqual(['2', '—', '']);
    expect(barState([value(2), none], [true, false])).toEqual({ kind: 'ok', values: [2, 0] });
  });

  it('show a missing number with labels=none too, and the segments in place of a total with labels=value', () => {
    expect([barTextHidden('none', false, '5'), barTextHidden('none', false, '—')]).toEqual([true, false]);
    expect([barTextHidden('value', false, '5'), barTextHidden('value', true, '5'), barTextHidden('total', true, '5')]).toEqual([false, true, false]);
  });

  it('name the bar and the segment of an error, the first in reading order', () => {
    const shown = [[true, true], [true, true]];
    expect(stackState([[value(1), value(-2)], [error, value(1)]], shown, 'sum')).toEqual({ kind: 'error', bar: 1, segment: 0, message: 'division by zero' });
    expect(stackState([[value(1), value(-2)], [error, value(1)]], shown, 'percent')).toEqual({ kind: 'error', bar: 0, segment: 1, message: 'stack=percent needs values of 0 or more (got -2)' });
    expect(stackState([[none], [value(1)]], [[true], [true]], 'sum')).toEqual({ kind: 'ok', values: [[0], [1]], missing: [[true], [false]] });
  });

  it('write the shown segments of a stack with their shares, and a sum with a missing part as missing', () => {
    const state = stackState([[value(1), value(5), none, value(3)], [none, value(1), value(1), value(1)]], [[true, false, true, true], [false, false, false, false]], 'percent');
    expect(stackTexts(state, [[true, false, true, true], [false, false, false, false]], ['A', 'B', 'C', 'D'], 'percent', auto, 'en-US')).toEqual({
      totals: ['—', ''], parts: [['A 1 (25%)', '', ', C —', ', D 3 (75%)'], ['', '', '', '']],
    });
    expect(stackTexts({ kind: 'ok', values: [[1, 2, 3]] }, [[false, true, true]], ['A', 'B', 'C'], 'sum', auto, 'en-US')).toEqual({ totals: ['5'], parts: [['', 'B 2', ', C 3']] });
    const zero = stackState([[value(0), value(0)]], [[true, true]], 'percent');
    expect(stackTexts(zero, [[true, true]], ['A', 'B'], 'percent', auto, 'en-US')).toEqual({ totals: ['0'], parts: [['A 0 (0%)', ', B 0 (0%)']] });
  });
});
