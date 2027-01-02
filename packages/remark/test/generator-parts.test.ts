import type { RowsResult, ScalarResult } from '@vchernoy/calc';
import { describe, expect, it } from 'vitest';
import { checkTone, toneCells, toneConditions } from '../src/cell-tone.js';
import type { NumberResult } from '../src/chart.js';
import { rowsSource } from '../src/generated-rows.js';
import { generatedTable } from '../src/generated-table.js';
import * as generator from '../src/generator.js';
import { lineCells, seriesPoints, xResults, type LineTemplate } from '../src/line-cells.js';
import { lineScale } from '../src/line-scale.js';
import { rowTexts, xLabels } from '../src/line-x-axis.js';
import { attributeName, span, svgMarkup } from '../src/pieces.js';
import { STRING_OUTPUT_LIMIT, StringOutput } from '../src/string-output.js';

/** The modules behind `@vchernoy/remark-active/generator`; bars are in generated-bars.test.ts. */

const v = (value: number) => ({ kind: 'value' as const, value });
const err = (message: string) => ({ kind: 'error' as const, message });
const none = { kind: 'none' as const };
const text = (value: string) => ({ kind: 'string' as const, value });

it('exports what the runtime of the same version imports', () => {
  expect(Object.keys(generator).sort()).toEqual([
    'GENERATOR_KEYS', 'MAX_COLUMNS', 'MAX_ROWS', 'MAX_SERIES', 'MAX_TABLE_CELLS', 'MAX_UNIT_LENGTH', 'STRING_OUTPUT_LIMIT', 'StringOutput',
    'attributeName', 'barsCells', 'barsLabelCells', 'barsMissingCells', 'cellText', 'cellUnits', 'formatScale', 'generatedBars', 'generatedLine', 'generatedTable',
    'labelText', 'lineCells', 'lineDrawing', 'lineScale', 'lineValuesAttribute', 'niceStep', 'parseLabelTemplate', 'parseLineValues', 'rowCapacity', 'rowsSource', 'rowsStatus',
    'scaleAt', 'scaleFloor', 'scaleLabels', 'stepFloor', 'svgMarkup', 'toneCells', 'unitFits', 'unitText', 'xTicks',
  ]);
});

it('takes only the source of the rows from a generator, without undefined keys', () => {
  expect(rowsSource({ from: 'a', next: 'b', until: 'c', limit: 3 } as Parameters<typeof rowsSource>[0])).toStrictEqual({ from: 'a', next: 'b' });
  expect([rowsSource({ rows: 'r' }), rowsSource({ from: 'a', rows: 'r' })]).toStrictEqual([{ rows: 'r' }, { from: 'a', rows: 'r' }]);
});

describe('pieces', () => {
  it('writes the names of data- and aria- attributes with dashes, and the others in lower case', () => {
    expect(['className', 'tabIndex', 'dataActiveBarColor', 'ariaHidden', 'colSpan', 'dir', 'dataset'].map(attributeName)).toEqual(['class', 'tabindex', 'data-active-bar-color', 'aria-hidden', 'colspan', 'dir', 'dataset']);
  });

  it('takes one text or several children for a span', () => {
    expect([span(['a'], 'x', { hidden: true }), span(['a'], [span([], ''), 'y'])]).toEqual([{ tag: 'span', props: { className: ['a'], hidden: true }, children: ['x'] }, { tag: 'span', props: { className: ['a'] }, children: [{ tag: 'span', props: { className: [] }, children: [''] }, 'y'] }]);
  });

  it('escapes the attributes of a drawing and keeps their order', () => {
    expect(svgMarkup({ tag: 'g', attrs: [['x', '1'], ['class', 'a"b<c&d']], children: [{ tag: 'line', attrs: [] }] })).toBe('<g x="1" class="a&quot;b&lt;c&amp;d"><line></line></g>');
  });
});

describe('the budget for Calc text', () => {
  const LIMIT = 256 * 1024;

  it('counts the bytes of every copy, and nothing but texts', () => {
    const output = new StringOutput();
    for (const other of [v(1), err('x'.repeat(50)), none]) expect(output.accept(other)).toBe(other);
    expect(output.retainedBytes).toBe(0);
    output.accept(text('é€'), undefined, 3);
    expect(output.retainedBytes).toBe(15);
  });

  it('gives a text as the page will have it', () => {
    expect(new StringOutput().accept(text('a\r\nb\rc\nd\0'))).toEqual(text('a\nb\nc\nd\ufffd'));
  });

  it('fills up to the last byte, and a refused text takes nothing', () => {
    const output = new StringOutput();
    output.accept(text('x'.repeat(LIMIT - 2)));
    expect(output.accept(text('abc'))).toEqual(err(STRING_OUTPUT_LIMIT));
    expect(output.accept(text('a'), undefined, 3)).toEqual(err(STRING_OUTPUT_LIMIT));
    expect(output.accept(text('ab'))).toEqual(text('ab'));
    expect([output.retainedBytes, output.accept(text('')), output.accept(text('a'))]).toEqual([LIMIT, text(''), err(STRING_OUTPUT_LIMIT)]);
  });

  it('gives back all that a view holds, once', () => {
    const output = new StringOutput(), one = {}, two = {};
    for (const view of [one, two, one, undefined]) output.accept(text('abc'), view);
    output.release(one);
    expect(output.retainedBytes).toBe(6);
    output.release(one);
    output.release({});
    expect(output.retainedBytes).toBe(6);
  });
});

describe('the tone of a cell', () => {
  it('finds the results of the conditions after the columns, in the order of toneCells', () => {
    const tones = [{ good: 'g0' }, undefined, { good: 'g2', bad: 'b2' }, {}];
    expect(toneCells(tones)).toEqual(['g0', 'b2', 'g2']);
    expect(toneConditions(tones)).toEqual([[{ tone: 'good', at: 4 }], [], [{ tone: 'bad', at: 5 }, { tone: 'good', at: 6 }], []]);
  });

  it('prefers bad, and gives none when a condition failed or is missing', () => {
    const conditions = [{ tone: 'bad' as const, at: 0 }, { tone: 'good' as const, at: 1 }];
    const tone = (...cells: ScalarResult[]) => checkTone(conditions, cells);
    expect([tone(v(1), v(1)), tone(v(0), v(-1)), tone(v(0), v(0))]).toStrictEqual([{ tone: 'bad', errors: [] }, { tone: 'good', errors: [] }, { errors: [] }]);
    expect([tone(v(1), none), tone(none, v(1)), checkTone([], [v(1)])]).toStrictEqual([{ errors: [] }, { errors: [] }, { errors: [] }]);
    expect(tone(err('a'), err('b'))).toStrictEqual({ errors: [{ message: 'a', tone: 'bad' }, { message: 'b', tone: 'good' }] });
  });
});

it('reports the first value and the first condition that failed in a column of a table, each on its own', () => {
  const cells = [[v(1), err('value'), err('tone')], [err('first'), err('later'), err('later')]];
  const { errors } = generatedTable({ count: 2, shown: [0, 1], cells, end: { kind: 'until' } }, [], 'en-US', 9, true, undefined, undefined, undefined, undefined, [undefined, { bad: 'b' }]);
  expect(errors).toEqual([{ column: 1, row: 0, message: 'value' }, { column: 1, row: 0, message: 'tone', tone: 'bad' }, { column: 0, row: 1, message: 'first' }]);
});

describe('the sort key of a table', () => {
  const table = (keys: ScalarResult[], order: 'asc' | 'desc', end: RowsResult['end'] = { kind: 'until' }) => {
    const { rows, ...rest } = generatedTable({ count: 9, shown: keys.map((_, i) => 2 * i), cells: keys.map((key, i) => [v(i), key]), end }, [], 'en-US', 9, true, order);
    return { rows: rows.map(row => row.children!.map(cell => (cell as { children: string[] }).children[0])).join(), ...rest };
  };

  it('is no cell of its row, and keeps the order of equal ones', () => {
    expect(table([v(2), v(1), v(2), v(1)], 'asc')).toEqual({ rows: '1,3,0,2', status: '', errors: [] });
    expect(table([v(2), v(1), v(2), v(1)], 'desc').rows).toBe('0,2,1,3');
  });

  it('leaves the rows as they are when one is no number, and says so after the status of the rows', () => {
    expect(table([v(2), text('a'), none], 'asc')).toEqual({ rows: '0,1,2', status: '⚠ sortBy, row 3: sortBy needs a number', errors: [{ column: 1, row: 2, message: 'sortBy needs a number' }] });
    expect(table([v(2), v(1), err('bad')], 'desc', { kind: 'max' }).status).toBe('Stopped at limit=9 rows; until was not reached. ⚠ sortBy, row 5: bad');
  });
});

describe('the cells of a line chart', () => {
  const series = [{ label: 'A', value: 'a', color: 1 }, { label: 'B', value: 'b', color: 2 }];
  const result = (...cells: NumberResult[][]): RowsResult<NumberResult> => ({ count: cells.length, shown: cells.map((_, i) => i), cells, end: { kind: 'until' } });
  const POINT = 'a line value must be a finite number';

  it('are x, when there is one, and then a value for each series', () => {
    const withX: LineTemplate = { x: 'x', series };
    expect([lineCells(withX), lineCells({ series })]).toEqual([['x', 'a', 'b'], ['a', 'b']]);
    const cells = result([v(7), v(1), v(2)], [none, v(3), v(4)]);
    expect([xResults(withX, cells), seriesPoints(withX, cells, [true, true])]).toEqual([[v(7), none], [[v(1), v(3)], [v(2), v(4)]]]);
    expect([xResults({ series }, cells), seriesPoints({ series }, cells, [true, true])]).toEqual([undefined, [[v(7), none], [v(1), v(3)]]]);
  });

  it('are numbers that can be drawn, gaps or errors, and not read for a hidden series', () => {
    expect(seriesPoints({ series }, result([v(Infinity)], [v(NaN)], [none], [err('e')], [v(0)]), [true, false])).toEqual([[err(POINT), err(POINT), none, err('e'), v(0)], undefined]);
  });
});

it('reports the first problem of every series of a line chart, and of x, after those of show=', () => {
  const t: LineTemplate = { x: 'x', series: ['A', 'B', 'C'].map(label => ({ label, value: 'v', color: 1 })) };
  const cells: NumberResult[][] = [[v(0), v(1), err('b0'), err('unseen')], [err('x1'), err('a1'), err('b1'), v(1)], [err('x2'), err('a2'), v(NaN), v(1)]];
  const { problems, status } = generator.generatedLine(t, { count: 5, shown: [0, 2, 4], cells, end: { kind: 'max' } }, [undefined, err('show'), v(0)], { format: { kind: 'auto' }, xformat: { kind: 'auto' }, locale: 'en-US', limit: 5, hasUntil: true });
  expect(problems).toEqual([{ kind: 'show', series: 1, row: 0, message: 'show' }, { kind: 'x', series: -1, row: 2, message: 'x1' }, { kind: 'value', series: 0, row: 2, message: 'a1' }, { kind: 'value', series: 1, row: 0, message: 'b0' }]);
  expect(status).toBe('Stopped at limit=5 rows; until was not reached. ⚠ B: show: show');
});

describe('the x of the rows of a line chart', () => {
  const int = { kind: 'int' as const };

  it('is the number of the row without x=', () => {
    expect(rowTexts([0, 1500], undefined, int, 'en-US')).toEqual([{ text: '0' }, { text: '1,500' }]);
  });

  it('keeps a missing number apart from one that failed', () => {
    expect(rowTexts([0, 1, 2], [v(2.4), none, err('e')], int, 'en-US')).toEqual([{ text: '2' }, { text: '—' }, { text: '⚠ e', error: 'e' }]);
  });

  it('labels a slot for every generated row, shown or not, and only marks an x that failed', () => {
    const label = (value: string) => ({ tag: 'span', children: [{ tag: 'span', children: [value] }] }), blank = { tag: 'span' };
    expect(xLabels([0, 2, 3], 4, [{ text: 'a' }, { text: '⚠ long message', error: 'long message' }, { text: 'c' }])).toStrictEqual([label('a'), blank, label('⚠'), label('c')]);
    // Of 21 rows, one in four is far enough from the label before it; the last row is always labeled.
    const rows = Array.from({ length: 21 }, (_, i) => i);
    expect(xLabels(rows, 21, rows.map(r => ({ text: String(r) }))).flatMap((slot, i) => (slot.children ? [i] : []))).toEqual([0, 4, 8, 12, 16, 20]);
    expect(xLabels([], 0, [])).toEqual([]);
  });
});

describe('the value axis with one fixed end', () => {
  it('runs up from min in round steps, and one step without a value above it', () => {
    expect(lineScale([30, 100], 25).ticks).toEqual([25, 45, 65, 85, 105]);
    expect([lineScale([], 5).ticks, lineScale([1], 5, undefined, 10).ticks]).toEqual([[5, 6], [5, 15]]);
  });

  it('has one step for a value that is no number', () => {
    expect(lineScale([NaN], 5).ticks).toEqual([5, 6]);
  });

  it('runs down from max to the smallest value or 0', () => {
    expect([lineScale([5], undefined, 100).ticks, lineScale([-30], undefined, 90).ticks]).toEqual([[0, 25, 50, 75, 100], [-60, -10, 40, 90]]);
    // The steps reach 10/3 only about, and the axis ends at the number that the author gave.
    expect([lineScale([-5], undefined, 10 / 3).ticks.at(-1), lineScale([-5], undefined, 10 / 3).hi]).toEqual([10 / 3, 10 / 3]);
  });

  it('is 0 to 1, or to one step, without values', () => {
    expect([lineScale([]).ticks, lineScale([0], undefined, undefined, 1000).ticks, lineScale([0], undefined, undefined, 0.01).ticks]).toEqual([[0, 1], [0, 1000], [0, 1]]);
  });
});
