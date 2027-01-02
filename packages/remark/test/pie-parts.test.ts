import { createSession, parse } from '@vchernoy/calc';
import type { Element } from 'hast';
import type { RootContent } from 'mdast';
import { describe, expect, it } from 'vitest';
import type { ChartItemContext } from '../src/chart-items.js';
import { createProcessor } from '../src/index.js';
import { pieShapes } from '../src/pie-drawing.js';
import { pieFigure } from '../src/pie-figure.js';
import { pieOptionProperties, readPieOptions, type PieOptions } from '../src/pie-options.js';
import { drawSlices, readSlices } from '../src/pie-slices.js';
import { pieState } from '../src/pie-state.js';
import { pieTexts } from '../src/pie-texts.js';
import type { NumberResult } from '../src/number-results.js';

const value = (v: number): NumberResult => ({ kind: 'value', value: v });
const none: NumberResult = { kind: 'none' };
const auto = { kind: 'auto' } as const;

describe('the options of a pie', () => {
  it('are read with their defaults', () => {
    expect(readPieOptions({})).toEqual({ labels: 'percent', share: { kind: 'percent', digits: 0 }, format: auto });
    expect(readPieOptions({ labels: 'both', share: 'percent:2', format: 'int' })).toEqual({ labels: 'both', share: { kind: 'percent', digits: 2 }, format: { kind: 'int' } });
    expect(readPieOptions({ digits: '15' })).toMatchObject({ share: { kind: 'percent', digits: 15 } });
  });

  it.each<[Record<string, string | null>, string]>([
    [{ labels: 'x', foo: '1' }, 'pie accepts only labels, share (or digits), and format'],
    [{ labels: '' }, 'unknown labels "" (use percent, value, both or none)'],
    [{ labels: 'none', share: 'percent', digits: '1' }, 'use share=percent:N or digits=N, not both'],
    [{ labels: 'none', share: 'nope' }, 'share sets how percentages are shown; it needs labels=percent or labels=both'],
    [{ labels: 'value', digits: 'x' }, 'digits sets how percentages are shown; it needs labels=percent or labels=both'],
    [{ share: null }, 'share is a fraction of the total: use share=percent or share=percent:N'],
    [{ share: 'nope', format: 'nope' }, 'unknown format "nope"'],
    [{ digits: null }, 'digits must be a whole number from 0 to 15'],
    [{ digits: '16' }, 'digits must be a whole number from 0 to 15'],
    [{ digits: 'x', format: 'int' }, 'digits must be a whole number from 0 to 15'],
    [{ format: 'nope' }, 'format sets how values are shown; it needs labels=value or labels=both'],
    [{ labels: 'value', format: 'nope' }, 'unknown format "nope"'],
  ])('%j: %s', (attrs, problem) => {
    expect(String(readPieOptions(attrs)).slice(0, problem.length)).toBe(problem);
  });

  it('are on the figure only if the author gave them, except the labels', () => {
    const properties = (attrs: Record<string, string | null>) => pieOptionProperties(attrs, readPieOptions(attrs) as PieOptions);
    const always = { className: ['active-chart', 'active-pie'], dataActiveChart: 'pie' };
    expect(properties({})).toEqual({ ...always, dataActivePieLabels: 'percent' });
    expect(properties({ digits: '2' })).toEqual({ ...always, dataActivePieLabels: 'percent', dataActivePieShare: 'percent:2' });
    expect(properties({ labels: 'both', share: 'percent', format: null })).toEqual({ ...always, dataActivePieLabels: 'both', dataActivePieShare: 'percent:0', dataActiveFormat: '' });
  });
});

describe('the slices of a pie', () => {
  const program = parse([{ id: 'c', text: 'input n = 3 in 0..10\ninput off = 0 in 0..1\nm = if n > 2 then none else n' }]);
  if (program.diagnostics.length) throw new Error('invalid fixture');

  /** Reads the ::lines of a source and draws them. `log` has every evaluation and report, in order. */
  function setup(lines: string[], shown = true) {
    const log: string[] = [];
    const session = createSession(program);
    const compile = ((...args: Parameters<typeof session.compile>) => {
      const compiled = session.compile(...args);
      return { ...compiled, evaluate: () => { log.push(args[0]); return compiled.evaluate(); } };
    }) as typeof session.compile;
    const ctx: ChartItemContext & { locale: string } = {
      locale: 'en-US', showsMissing: { missing: true }, session: { ...session, compile },
      chartLabel: node => { const text = node.children.map(child => ('value' in child ? child.value : '')).join(''); return { text, name: text, key: text, content: text ? [{ type: 'text', value: text }] : [] }; },
      liveAttribute: raw => compile(raw!, 'value'),
      at: node => node.position && { line: node.position.start.line, column: node.position.start.column },
      report: (d, place) => log.push(`${place!.line}: ${d.message}`),
    };
    const slices = readSlices(createProcessor().parse(lines.join('\n')).children as RootContent[], shown, ctx);
    if ('problem' in slices) return { log, problem: [slices.problem, slices.where?.position?.start.line] };
    const read = log.splice(0);
    const body = drawSlices(slices, { labels: 'percent', share: { kind: 'percent', digits: 0 }, format: auto }, shown, ctx);
    return { read, log, slices, body };
  }
  const row = (li: unknown) => { const { properties, children } = li as Element; return [properties, ...(children as Element[]).map(c => [c.properties.className, c.children.map(t => (t as { value: string }).value).join('')])]; };

  it('are read and evaluated line by line, with the color of their place or their own', () => {
    const { slices, read } = setup(['::slice[A]{value=n}', '::slice[B]{value="1 + 1" color=1}', '::slice[C]{value=m show=off}']);
    expect(slices!.map(({ name, result, color }) => [name, result, color])).toEqual([['slice "A"', value(3), 1], ['slice "B"', value(2), 1], ['slice "C"', none, 3]]);
    expect(read).toEqual(['n', '1 + 1', 'm']);
  });

  it('stop at the first line with a problem', () => {
    const needs = 'each slice needs value= with a calc expression, and optionally color= and show=';
    expect(setup(['::slice[A]{value=n}', '::slice[B]{size=1}', 'text'])).toEqual({ problem: [needs, 2], log: ['n'] });
    expect(setup(['::slice[A]{value=n}', '::bar[B]{value=1}']).problem).toEqual(['pie children must be ::slice[label]{value=expression}', 2]);
    expect(setup([':slice[A]{value=n}']).problem).toEqual(['pie children must be ::slice[label]{value=expression}', 1]);
    expect(setup([]).problem).toEqual(['pie needs 1 to 24 slices', undefined]);
    expect(setup(Array.from({ length: 25 }, () => '::slice[A]{value=n}'))).toEqual({ problem: ['pie needs 1 to 24 slices', undefined], log: [] });
    expect(setup(Array.from({ length: 24 }, () => '::slice[A]{value=n}')).slices).toHaveLength(24);
  });

  it('are drawn as rows of the legend', () => {
    const { body, log } = setup(['::slice[A]{value=n}', '::slice[B]{value=1 color=5 show="n > 5"}', '::slice[C]{value=1}']);
    expect(body).toMatchObject({ shares: [0.75, 0, 0.25], colors: [1, 5, 3], status: '' });
    expect(body!.rows.map(row)).toEqual([
      [{ className: ['active-chart-item'], dataActiveSlice: 'n' }, [['active-chart-swatch', 'active-chart-c1'], ''], [['active-chart-label'], 'A'], [['active-chart-share'], '75%']],
      [{ className: ['active-chart-item'], dataActiveSlice: '1', dataActiveShow: 'n > 5', hidden: true }, [['active-chart-swatch', 'active-chart-c5'], ''], [['active-chart-label'], 'B'], [['active-chart-share'], '']],
      [{ className: ['active-chart-item'], dataActiveSlice: '1' }, [['active-chart-swatch', 'active-chart-c3'], ''], [['active-chart-label'], 'C'], [['active-chart-share'], '25%']],
    ]);
    expect(log).toEqual(['n > 5']);
  });

  it('report the errors of show= first, then that of a value, and keep the others empty', () => {
    const { body, log } = setup(['::slice[A]{value=n}', '::slice[B]{value=-1}', '::slice[C]{value=1 show="1 / off"}']);
    expect(log).toEqual(['1 / off', '3: slice "C": show: division by zero', '2: slice "B": a slice value can\'t be negative (got -1)']);
    expect(body).toMatchObject({ shares: undefined, status: '' });
    expect(body!.rows.map(li => row(li).at(-1))).toEqual([
      [['active-chart-share'], ''], [['active-chart-share', 'active-error'], "⚠ a slice value can't be negative (got -1)"], [['active-chart-share', 'active-error'], '⚠ show: division by zero'],
    ]);
  });

  it('say on a failed slice what is wrong with its value, not with its show=', () => {
    const { body } = setup(['::slice[A]{value=-1 show="1 / off"}']);
    expect(row(body!.rows[0]).at(-1)).toEqual([['active-chart-share', 'active-error'], "⚠ a slice value can't be negative (got -1)"]);
  });

  it('are neither evaluated nor drawn in a hidden pie', () => {
    const { body, log, read } = setup(['::slice[A]{value="1 / off" show=off}'], false);
    expect([...read!, ...log]).toEqual([]);
    expect(body).toMatchObject({ shares: undefined, colors: [1], status: '' });
    expect(row(body!.rows[0])).toEqual([{ className: ['active-chart-item'], dataActiveSlice: '1 / off', dataActiveShow: 'off' }, expect.anything(), expect.anything(), [['active-chart-share'], '']]);
  });
});

describe('the figure of a pie', () => {
  it('has the numbers of the drawing, which is a named image, and a status only if there is one', () => {
    const caption = { type: 'text', value: 'T' } as const, li = { type: 'element', tagName: 'li', properties: {}, children: [] } as const;
    const figure = pieFigure('T', caption, { className: ['a'] }, { shares: [0.25, 0.75], colors: [1, 2], rows: [li as never], status: '' });
    expect(figure.hProperties).toEqual({ className: ['a'], dataActivePieShares: '0.25,0.75', dataActivePieColors: '1,2' });
    const [first, graphic, legend, status] = figure.hChildren as [unknown, Element, Element, Element];
    expect(first).toBe(caption);
    expect(graphic.properties).toEqual({ className: ['active-pie-graphic'], role: 'img', ariaLabel: 'Pie chart: T' });
    expect(legend.children).toEqual([li]);
    expect(status.properties.hidden).toBe(true);
    const empty = pieFigure('T', caption, {}, { shares: undefined, colors: [1], rows: [], status: 'Nothing to show.' });
    expect(empty.hProperties).toEqual({ dataActivePieColors: '1' });
    expect(empty.hChildren[3]).toMatchObject({ properties: { hidden: false }, children: [{ value: 'Nothing to show.' }] });
  });
});

describe('the texts of a pie', () => {
  const status = (results: NumberResult[], shown?: boolean[]) => pieTexts(pieState(results, shown), results.length, 'percent', 0, auto, 'en-US', shown);

  it('say why there is no pie (#547)', () => {
    expect(status([value(0), value(0)])).toEqual({ texts: ['', ''], status: 'Nothing to show: every slice is 0.' });
    expect(status([none, none])).toEqual({ texts: ['—', '—'], status: 'Nothing to show: no slice has a value.' });
    expect(status([value(0), none])).toEqual({ texts: ['', '—'], status: 'Nothing to show: every slice is 0 or missing.' });
    // Only the slices that aren't hidden count.
    expect(status([value(0), none], [true, false])).toEqual({ texts: ['', ''], status: 'Nothing to show: every slice is 0.' });
    expect(status([value(0), none], [false, true])).toEqual({ texts: ['', '—'], status: 'Nothing to show: no slice has a value.' });
    expect(status([value(0), none], [false, false])).toEqual({ texts: ['', ''], status: 'Nothing to show.' });
  });

  it('mark a missing slice with every kind of labels, and take the other slices as the whole', () => {
    const state = pieState([value(1), none, value(3)]);
    expect(state).toEqual({ kind: 'ok', values: [1, 0, 3], shares: [0.25, 0, 0.75], missing: [false, true, false] });
    expect(pieTexts(state, 3, 'none', 0, auto)).toEqual({ texts: ['', '—', ''], status: '' });
    expect(pieTexts(state, 3, 'both', 0, auto, 'en-US')).toEqual({ texts: ['1 (25%)', '—', '3 (75%)'], status: '' });
  });
});

describe('the drawing of a pie', () => {
  it('starts each slice where the one before it ends', () => {
    expect(pieShapes([0.25, 0.25, 0.5]).map(s => s.d)).toEqual(['M0 0L0 -1A1 1 0 0 1 1 0Z', 'M0 0L1 0A1 1 0 0 1 0 1Z', 'M0 0L0 1A1 1 0 0 1 0 -1Z']);
  });

  it('takes a slice of nearly everything for the whole disc', () => {
    expect(pieShapes([1 - 1e-10, 1e-10])).toEqual([{ index: 0, color: 1, full: true }, { index: 1, color: 2, d: 'M0 0L0 -1A1 1 0 0 1 0 -1Z' }]);
  });
});
