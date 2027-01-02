import type { Result } from '@vchernoy/calc';
import type { NumberResult } from '@vchernoy/remark-active/chart';
import { describe, expect, it } from 'vitest';
import { stackContent, type StackOptions, type StackResults } from '../src/stack-content.js';

const value = (n: number): Result => ({ kind: 'value', value: n });
const error = (message: string): Result => ({ kind: 'error', message });
const missing: NumberResult = { kind: 'none' };
const NAMES = ['Saved', 'Growth'];

/** Bars with two segments each, all shown unless a test says otherwise. */
function content(values: NumberResult[][], shows: Partial<Pick<StackResults, 'shows' | 'segmentShows'>> = {}, options: Partial<StackOptions> = {}) {
  return stackContent(
    { values, shows: values.map(() => undefined), segmentShows: values.map(row => row.map(() => undefined)), ...shows }, NAMES,
    { stack: 'sum', labels: 'total', format: { kind: 'auto' }, locale: 'en-US', max: undefined, ...options });
}
const plainTotal = { error: false, quiet: false, absent: false };

it('gives each bar its segments, its texts and its total', () => {
  expect(content([[value(1), value(3)], [value(2), value(0)]])).toEqual({
    key: [true, true], zero: undefined,
    bars: [
      { hidden: false, parts: [{ hidden: false, text: 'Saved 1' }, { hidden: false, text: ', Growth 3' }], total: { text: '4', ...plainTotal },
        drawn: [{ segment: 0, x: 0, width: 0.25 }, { segment: 1, x: 0.25, width: 0.75 }] },
      { hidden: false, parts: [{ hidden: false, text: 'Saved 2' }, { hidden: false, text: ', Growth 0' }], total: { text: '2', ...plainTotal },
        drawn: [{ segment: 0, x: 0, width: 0.5 }] },
    ],
  });
  expect(content([[value(-1), value(3)]]).zero).toBe(0.25);
  expect(content([[value(1), value(3)]], {}, { stack: 'percent' }).bars[0]!.parts.map(part => part.text)).toEqual(['Saved 1 (25%)', ', Growth 3 (75%)']);
  expect(content([[value(1), value(3)]], {}, { max: 2 }).bars[0]!.drawn).toEqual([{ segment: 0, x: 0, width: 0.5 }, { segment: 1, x: 0.5, width: 0.5 }]);
});

describe('hidden items', () => {
  it('hides a bar with its show= or with all its segments, and a segment in the key only if no bar shows it', () => {
    const { key, bars } = content([[value(1), value(3)], [value(2), value(5)], [value(4), value(6)]], {
      shows: [value(0), undefined, value(1)],
      segmentShows: [[undefined, value(1)], [value(0), value(0)], [undefined, value(0)]],
    });
    expect(key).toEqual([true, false]);
    expect(bars.map(bar => bar.hidden)).toEqual([true, true, false]);
    expect(bars.map(bar => bar.drawn)).toEqual([undefined, undefined, [{ segment: 0, x: 0, width: 1 }]]);
    // A segment of a hidden bar follows its own show= only.
    expect(bars.map(bar => bar.parts.map(part => part.hidden))).toEqual([[false, false], [true, true], [false, true]]);
  });

  it('has nothing to show without bars', () => {
    expect(content([])).toEqual({ key: [false, false], bars: [], zero: undefined });
  });
});

describe('errors', () => {
  it('names the segment of the first value that failed, and draws nothing', () => {
    const { bars } = content([[value(1), value(1)], [value(1), error('division by zero')], [error('later'), value(1)]]);
    expect(bars.map(bar => bar.total)).toEqual([
      { text: '', error: false, quiet: false, absent: false },
      { text: '⚠ Growth: division by zero', error: true, quiet: false, absent: false },
      { text: '', error: false, quiet: false, absent: false },
    ]);
    expect(bars.every(bar => bar.drawn === undefined && !bar.hidden)).toBe(true);
  });

  it('says that a show= failed: the bar\'s own one before those of its segments', () => {
    const { bars } = content([[value(1), value(3)], [value(1), value(3)]], {
      shows: [error('first'), undefined],
      segmentShows: [[error('second'), undefined], [undefined, error('third')]],
    });
    expect(bars.map(bar => bar.total)).toEqual([
      { text: '⚠ show: first', error: true, quiet: false, absent: false },
      { text: '⚠ Growth: show: third', error: true, quiet: false, absent: false },
    ]);
    // The items stay shown and drawn.
    expect(bars.map(bar => bar.hidden)).toEqual([false, false]);
    expect(bars[0]!.drawn).toHaveLength(2);
  });

  it('keeps a bar whose show= failed even with all segments hidden', () => {
    const { bars, key } = content([[value(1), value(3)]], { shows: [error('first')], segmentShows: [[value(0), value(0)]] });
    expect(bars[0]).toMatchObject({ hidden: false, drawn: [], total: { text: '⚠ show: first' } });
    expect(key).toEqual([false, false]);
  });

  it('lets a failed value win over a failed show= of the same bar', () => {
    expect(content([[error('value'), value(3)]], { shows: [error('show')] }).bars[0]!.total.text).toBe('⚠ Saved: value');
  });
});

describe('the total', () => {
  it('is only for screen readers with labels=value and labels=none, unless it has an error or is missing', () => {
    const quiet = (labels: StackOptions['labels'], values: NumberResult[], shows?: Result) => content([values], { shows: [shows] }, { labels }).bars[0]!.total.quiet;
    const ok = [value(1), value(3)];
    expect([quiet('total', ok), quiet('value', ok), quiet('none', ok)]).toEqual([false, true, true]);
    expect([quiet('value', [missing, value(1)]), quiet('none', [missing, value(1)])]).toEqual([true, false]);
    expect([quiet('none', [error('x'), value(1)]), quiet('none', ok, error('x'))]).toEqual([false, false]);
  });

  it('is absent when the sum is too large for a number, but not in a hidden bar or beside an error', () => {
    const huge = [value(1e308), value(1e308)];
    expect(content([huge]).bars[0]!.total).toEqual({ text: '', error: false, quiet: false, absent: true });
    expect(content([huge], { shows: [value(0)] }).bars[0]!.total.absent).toBe(false);
    expect(content([huge], { shows: [error('x')] }).bars[0]!.total.absent).toBe(false);
  });
});
