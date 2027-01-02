import type { RowsResult, ScalarResult } from '@vchernoy/calc';
import { describe, expect, it } from 'vitest';
import { barsCells, barsLabelCells, barsMissingCells, readBarsCells, type BarsTemplate } from '../src/bars-cells.js';
import { failedShow, labelSpan, rowProblem, valueSpan, type BarsOptions, type BarsRow } from '../src/bars-rows.js';
import { STRING_OUTPUT_LIMIT, StringOutput, generatedBars, svgMarkup, type Piece } from '../src/generator.js';
import { plainBars } from '../src/generated-plain-bars.js';
import { stackedBars } from '../src/generated-stacked-bars.js';

/** The rows of a generated bar chart, built from results directly; the whole path from Markdown is in generated-rows.test.ts. */

const v = (value: number) => ({ kind: 'value' as const, value });
const err = (message: string) => ({ kind: 'error' as const, message });
const none = { kind: 'none' as const };
const text = (value: string) => ({ kind: 'string' as const, value });
const result = (cells: ScalarResult[][], end: RowsResult['end'] = { kind: 'until' }): RowsResult<ScalarResult> => ({ count: 2 * cells.length, shown: cells.map((_, i) => 2 * i), cells, end });
const OPTIONS: BarsOptions = { stack: 'sum', labels: 'value', format: { kind: 'auto' }, locale: 'en-US', max: undefined, limit: 9, hasUntil: false };
const row = (values: BarsRow['values'], show?: BarsRow['show'], segmentShows: BarsRow['segmentShows'] = [], n = 0): BarsRow => ({ row: n, label: { text: `R${n}`, content: [`R${n}`] }, values, show, segmentShows });

/** A tree as markup, to compare it at a glance. */
const html = (p: Piece | string): string => (typeof p === 'string' ? p : svgMarkup({
  tag: p.tag, attrs: Object.entries(p.props ?? {}).map(([k, x]) => [k === 'className' ? 'class' : k, x === true ? '' : [x].flat().join(' ')]),
}).replace(/<\/[^>]*>$/, `${(p.children ?? []).map(html).join('')}$&`));
/** Every row: `-` when hidden, then the text and the classes of its last part. */
const rows = (items: readonly Piece[]) => items.map(item => {
  const last = item.children!.at(-1) as Piece;
  return `${item.props!.hidden ? '- ' : ''}${last.children!.join('')} [${(last.props!.className as string[]).slice(1).join(' ')}]`;
});

const PLAIN: BarsTemplate = { label: ['Y ', { expression: 'y' }], show: 'on', value: 'a', color: 3 };
const SEGMENTS = [{ label: 'A', value: 'a', color: 1, show: 'sa' }, { label: 'B', value: 'b', color: 2 }, { label: 'C', value: 'c', color: 5, show: 'sc' }];
const STACKED: BarsTemplate = { label: [{ expression: 'y' }, ' of ', { expression: 'n' }], show: 'on', segments: SEGMENTS };

describe('the cells of a row', () => {
  it.each([
    ['plain', PLAIN, ['y', 'a', 'on'], 1, 2, { label: [v(0)], values: [v(1)], show: v(2), segmentShows: [] }],
    ['plain without show=', { label: ['All'], value: 'a' }, ['a'], 0, 1, { label: [], values: [v(0)], show: undefined, segmentShows: [] }],
    ['stacked', STACKED, ['y', 'n', 'a', 'b', 'c', 'on', 'sa', 'sc'], 2, 5, { label: [v(0), v(1)], values: [v(2), v(3), v(4)], show: v(5), segmentShows: [v(6), undefined, v(7)] }],
    ['stacked, only a segment with show=', { label: ['All'], segments: SEGMENTS }, ['a', 'b', 'c', 'sa', 'sc'], 0, 3, { label: [], values: [v(0), v(1), v(2)], show: undefined, segmentShows: [v(3), undefined, v(4)] }],
  ] as const)('are read in the order they are written in: %s', (_, t, cells, labels, missing, read) => {
    expect(barsCells(t)).toEqual(cells);
    expect([barsLabelCells(t), barsMissingCells(t)]).toEqual([labels, missing]);
    expect(readBarsCells(t, cells.map((_cell, i) => v(i)))).toEqual(read);
  });
});

describe('the parts of a row', () => {
  it('marks a label that failed, and one that is out of the budget', () => {
    const label = { text: 'a', content: ['a'] };
    expect(html(labelSpan(label, [{ tag: 'b' }]))).toBe('<span class="active-chart-label">a<b></b></span>');
    expect(label.content).toEqual(['a']);
    expect(labelSpan({ ...label, error: 'x' }).props!.className).toEqual(['active-chart-label', 'active-error']);
    expect(labelSpan({ ...label, error: STRING_OUTPUT_LIMIT }).props!.className).toEqual(['active-chart-label', 'active-error', 'active-text-limit']);
  });

  it('never hides what is wrong, or that a value is missing', () => {
    const classes = (...args: Parameters<typeof valueSpan>) => (valueSpan(...args).props!.className as string[]).slice(1);
    expect([classes('1', false, 'value', false), classes('1', false, 'none', false), classes('—', false, 'none', false), classes('⚠ x', true, 'none', false)]).toEqual([[], ['active-visually-hidden'], [], ['active-error']]);
    expect([classes('1', false, 'total', true), classes('1', false, 'value', true), classes('⚠ x', true, 'value', true)]).toEqual([[], ['active-visually-hidden'], ['active-error']]);
  });

  it('names the first show= that failed: the bar\'s own, then the segments\'', () => {
    expect(failedShow(row([], v(0), [undefined, v(1)]))).toBeUndefined();
    expect(failedShow(row([], err('own'), [err('first')]))).toEqual({ segment: -1, message: 'own' });
    expect(failedShow(row([], undefined, [v(1), undefined, err('third'), err('fourth')]))).toEqual({ segment: 2, message: 'third' });
    expect(rowProblem(row([], undefined, [], 4), 'show', 'third', 2)).toEqual({ row: 4, label: 'R4', message: 'third', where: 'show', segment: 2 });
  });
});

describe('plain bars', () => {
  it('draws the shown ones in one color, with the zero line', () => {
    const chart = plainBars([row([v(-5)]), row([v(99)], v(0)), row([v(15)], v(1)), row([none])], 9, OPTIONS);
    expect(chart).toMatchObject({ values: '-5,0,15,0', zero: 0.25, key: [], empty: false });
    expect(chart.tracks).toEqual([[{ x: 0, width: 0.25, color: 1 }], undefined, [{ x: 0.25, width: 0.75, color: 1 }], [{ x: 0.25, width: 0, color: 1 }]]);
    expect(rows(chart.items)).toEqual(['-5 []', '-  []', '15 []', '— []']);
    expect(html(chart.items[1]!)).toBe('<li class="active-chart-item" dataActiveBarColor="1" hidden=""><span class="active-chart-label">R0</span><span class="active-bar-track"></span><span class="active-chart-share"></span></li>');
    expect('problem' in chart).toBe(false);
  });

  it('draws nothing when a value failed, and names that one even if its show= failed too', () => {
    const chart = plainBars([row([v(1)], err('no')), row([err('bad')], err('no'), [], 7), row([err('worse')])], 2, { ...OPTIONS, labels: 'none' });
    expect(rows(chart.items)).toEqual(['⚠ show: no [active-error]', '⚠ bad [active-error]', ' [active-visually-hidden]']);
    expect([chart.tracks, 'values' in chart, 'zero' in chart]).toEqual([[undefined, undefined, undefined], false, false]);
    expect(chart.problem).toEqual({ row: 7, label: 'R7', message: 'bad', where: 'value', segment: -1 });
  });

  it('keeps a bar whose show= failed, with a note in place of its value', () => {
    const chart = plainBars([row([v(1)], err('no'))], 2, OPTIONS);
    expect(rows(chart.items)).toEqual(['⚠ show: no [active-error]']);
    expect([chart.values, chart.tracks, chart.empty]).toEqual(['1', [[{ x: 0, width: 1, color: 2 }]], false]);
  });

  it('is empty without a visible bar', () => {
    expect([plainBars([], 1, OPTIONS).empty, plainBars([row([err('unseen')], v(0))], 1, OPTIONS)]).toMatchObject([true, { empty: true, values: '0' }]);
  });
});

describe('stacked bars', () => {
  const shows = (a: BarsRow['show'], c: BarsRow['show']) => [a, undefined, c];

  it('draws the shown segments, each in its color, and keeps the others in the row', () => {
    const chart = stackedBars([row([v(2), v(3), v(5)], undefined, shows(v(1), v(0))), row([v(9), v(9), v(9)], v(0), shows(v(1), v(1)))], SEGMENTS, { ...OPTIONS, labels: 'total' });
    expect(chart).toMatchObject({ values: '2,3,0;0,0,0', key: [true, true, false], empty: false });
    expect(chart.tracks).toEqual([[{ segment: 0, x: 0, width: 0.4, color: 1 }, { segment: 1, x: 0.4, width: 0.6, color: 2 }], undefined]);
    expect(chart.items.map(html)).toEqual([
      '<li class="active-chart-item"><span class="active-chart-label">R0<span class="active-visually-hidden">: </span></span><span class="active-bar-track"></span>'
        + '<span class="active-bar-parts active-visually-hidden"><span class="active-bar-part" dataActiveColor="1">A 2</span><span class="active-bar-part" dataActiveColor="2">, B 3</span><span class="active-bar-part" dataActiveColor="5" hidden=""></span></span>'
        + '<span class="active-visually-hidden">; total </span><span class="active-chart-share">5</span></li>',
      '<li class="active-chart-item" hidden=""><span class="active-chart-label">R0<span class="active-visually-hidden">: </span></span><span class="active-bar-track"></span>'
        + '<span class="active-bar-parts active-visually-hidden"><span class="active-bar-part" dataActiveColor="1"></span><span class="active-bar-part" dataActiveColor="2"></span><span class="active-bar-part" dataActiveColor="5"></span></span>'
        + '<span class="active-visually-hidden">; total </span><span class="active-chart-share"></span></li>',
    ]);
  });

  it('shows the parts with labels=value, and hides "; total" when the total is too large for a number', () => {
    const [item] = stackedBars([row([v(1e308), v(1e308), v(0)], undefined, shows(undefined, undefined))], SEGMENTS, OPTIONS).items;
    const [, , parts, before, total] = item!.children as Piece[];
    expect([parts!.props, before!.props, total!.props, total!.children]).toEqual([{ className: ['active-bar-parts'] }, { className: ['active-visually-hidden'], hidden: true }, { className: ['active-chart-share', 'active-visually-hidden'] }, ['']]);
    // A note of a show= that failed stands there instead.
    const [failed] = stackedBars([row([v(1e308), v(1e308), v(0)], undefined, shows(undefined, err('c')))], SEGMENTS, OPTIONS).items;
    expect((failed!.children!.slice(3) as Piece[]).map(html)).toEqual(['<span class="active-visually-hidden">; total </span>', '<span class="active-chart-share active-error">⚠ C: show: c</span>']);
  });

  it('names the segment whose value or show= failed', () => {
    const rowsOf = (...list: BarsRow[]) => stackedBars(list, SEGMENTS, OPTIONS);
    const good = [v(1), v(1), v(1)];
    const shown = rowsOf(row(good, undefined, shows(undefined, err('c'))), row(good, err('bar'), shows(err('a'), undefined)));
    expect(rows(shown.items)).toEqual(['⚠ C: show: c [active-error]', '⚠ show: bar [active-error]']);
    expect([shown.values, shown.problem]).toEqual(['1,1,1;1,1,1', undefined]);
    const failed = rowsOf(row(good, undefined, shows(undefined, err('c'))), row([v(1), v(NaN), v(1)], err('bar'), shows(undefined, undefined), 6));
    expect(rows(failed.items)).toEqual(['⚠ C: show: c [active-error]', '⚠ B: a segment value must be a finite number [active-error]']);
    expect([failed.tracks, 'values' in failed, failed.problem]).toEqual([[undefined, undefined], false, { row: 6, label: 'R6', message: 'a segment value must be a finite number', where: 'value', segment: 1 }]);
  });

  it('keeps a bar without a visible segment only if its own show= failed', () => {
    const only = SEGMENTS.slice(0, 1);
    const hidden = stackedBars([row([v(1)], undefined, [v(0)])], only, OPTIONS);
    expect([hidden.empty, hidden.key, hidden.tracks, rows(hidden.items)]).toEqual([true, [false], [undefined], ['-  [active-visually-hidden]']]);
    const failed = stackedBars([row([v(1)], err('no'), [v(0)])], only, OPTIONS);
    expect([failed.empty, failed.tracks, rows(failed.items)]).toEqual([false, [[]], ['⚠ show: no [active-error]']]);
  });
});

describe('the whole chart', () => {
  const build = (cells: ScalarResult[][], end?: RowsResult['end'], t = PLAIN) => generatedBars(t, result(cells, end), { ...OPTIONS, hasUntil: true });

  it('reports the first problem: in a value, else in a label, else in a show=', () => {
    const show = [v(1), v(1), err('show')], label = [err('label'), v(1), err('other')], value = [v(3), err('value'), v(1)];
    expect(build([show, label, value]).problem).toEqual({ row: 4, label: 'Y 3', message: 'value', where: 'value', segment: -1 });
    expect(build([show, label, label]).problem).toEqual({ row: 2, label: '⚠ label', message: 'label', where: 'label', segment: -1 });
    expect(build([[v(1), v(1), v(1)], show]).problem).toEqual({ row: 2, label: 'Y 1', message: 'show', where: 'show', segment: -1 });
    expect('problem' in build([[v(1), v(1), v(1)]])).toBe(false);
    const good = [v(1), v(2), v(1), v(1), v(1)];
    expect(build([[...good, v(1), v(1), err('c')], [...good, err('own'), v(1), v(1)]], undefined, STACKED).problem).toEqual({ row: 0, label: '1 of 2', message: 'c', where: 'show', segment: 2 });
    expect(build([[v(1), v(2), v(1), v(1), err('c'), v(1), v(1), v(1)]], undefined, STACKED).problem).toMatchObject({ where: 'value', segment: 2 });
  });

  it('says why the rows ended, or else that nothing is visible', () => {
    const hidden = [v(1), v(1), v(0)];
    expect([build([hidden]).status, build([]).status, build([hidden], { kind: 'max' }).status, build([[v(1), v(1), v(1)]]).status]).toEqual(['Nothing to show.', 'Nothing to show.', 'Stopped at limit=9 rows; until was not reached.', '']);
    expect(build([], { kind: 'error', part: 'from', row: 0, message: 'bad' })).toMatchObject({ status: '⚠ from: bad', empty: true });
  });

  it('counts the labels of every row, hidden ones too, and gives the text back with the view', () => {
    const output = new StringOutput(), view = {};
    const chart = generatedBars(PLAIN, result([[text('abc'), v(1), v(0)], [text('é'), v(1), v(1)]]), OPTIONS, output, view);
    expect([chart.items.length, output.retainedBytes]).toEqual([2, 5]);
    output.release(view);
    expect(output.retainedBytes).toBe(0);
    output.accept(text('x'.repeat(256 * 1024 - 4)));
    const limited = generatedBars(PLAIN, result([[text('abc'), v(1), v(1)], [text('de'), v(2), v(1)], [text('f'), v(3), v(1)]]), OPTIONS, output, view);
    expect(limited.items.map(item => html(item.children![0]!))).toEqual([
      '<span class="active-chart-label">Y <span dir="auto">abc</span></span>',
      `<span class="active-chart-label active-error active-text-limit">⚠ ${STRING_OUTPUT_LIMIT}</span>`,
      '<span class="active-chart-label">Y <span dir="auto">f</span></span>',
    ]);
    expect([limited.values, limited.problem]).toEqual(['1,2,3', { row: 2, label: `⚠ ${STRING_OUTPUT_LIMIT}`, message: STRING_OUTPUT_LIMIT, where: 'label', segment: -1 }]);
  });
});
