// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderActive } from '../src/index.js';
import { MAX_TABLE_CELLS, generatedLine, lineDrawing, lineScale, lineValuesAttribute, niceStep, formatScale, parseLineValues, scaleAt, scaleFloor, scaleLabels, stepFloor, svgMarkup, xTicks, type LineTemplate } from '../src/generator.js';
import { formatNumber, parseFormat, type Format, type Result, type RowsResult } from '@vchernoy/calc';

/** Generated line charts (#365, part 2): the shared pieces, and :::line at render. */

const CALC = `\`\`\`calc
input years = 3 in 0..40
input fee = 1 in 0..5
fn step(r) r with { year: r.year + 1, paid: r.paid + 100, balance: r.balance * 1.1 + 100 }
y0 = { year: 0, paid: 1000, balance: 1000 }
\`\`\`
`;
// The calc block is lines 1–6; a document's first directive is on line 8.
const render = (body: string) => renderActive(`${CALC}\n${body}`, { locale: 'en-US' });
const messages = (body: string) => render(body).messages.map(m => [m.line, m.severity, m.message]);
const dom = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d; };
const LINE = (attrs = 'from=y0 next="step(row)" until="row.year >= years" limit=10 x=row.year xlabel=Year format=int', series = '::series[Balance]{value=row.balance color=3}\n::series[Paid]{value=row.paid}') => `:::line[Balance]{${attrs}}\n${series}\n:::\n`;
const v = (value: number): Result => ({ kind: 'value', value });
const err = (message: string): Result => ({ kind: 'error', message });

describe('scale', () => {
  it('picks round steps, never below what the format can show', () => {
    expect([0.3, 1, 1.5, 3, 7845, 18, 20, 21, 2.2].map(r => niceStep(r))).toEqual([0.5, 1, 2, 5, 10000, 20, 20, 25, 5]);
    expect(niceStep(0.3, 1)).toBe(1);
    expect(niceStep(0, 0)).toBe(1);
    expect(stepFloor({ kind: 'int' })).toBe(1);
    expect(stepFloor({ kind: 'fixed', digits: 2 })).toBe(0.01);
    expect(stepFloor({ kind: 'pct', digits: 0 })).toBe(1);
    expect(stepFloor({ kind: 'percent', digits: 1 })).toBeCloseTo(0.001);
    // auto and plain show at most six decimals; compact:N follows the largest number's size (#144, #383).
    expect(stepFloor({ kind: 'auto' })).toBe(1e-6);
    expect(stepFloor({ kind: 'plain' })).toBe(1e-6);
    expect(stepFloor({ kind: 'plain', digits: 1 })).toBe(0.1);
    expect(stepFloor({ kind: 'compact', digits: 2 }, 12345)).toBe(1000);
    expect(stepFloor({ kind: 'compact', digits: 3 }, 12345)).toBe(100);
    expect(stepFloor({ kind: 'compact', digits: 2 }, 0)).toBe(0);
  });

  it('never gives two value labels the same text, for tiny values and compact numbers (#383)', () => {
    const labels = (values: number[], spec: string, min?: number, max?: number) => {
      const format = parseFormat(spec) as Format;
      return lineScale(values, min, max, scaleFloor(format, values, min, max)).ticks.map(v => formatNumber(v, format, 'en-US'));
    };
    const distinct = (texts: string[]) => new Set(texts).size === texts.length;
    for (const [values, spec] of [[[1e-8, 2e-8], 'auto'], [[3e-7], 'plain'], [[1000, 1050], 'compact'], [[12345, 12399], 'compact'], [[9_950_000, 9_990_000], 'compact:3'], [[0.0001, 0.0004], 'compact']] as const)
      expect(distinct(labels([...values], spec)), `${spec} ${values}`).toBe(true);
    expect(distinct(labels([1205], 'compact', 1200))).toBe(true);
    // Rounding out can cross a power of ten: 9,950 and 9,960 reach 10,050, which compact shows as 10K (#387 review).
    const crossed = (values: number[], spec: string, min?: number, max?: number) => formatScale(values, parseFormat(spec) as Format, min, max).ticks.map(v => formatNumber(v, parseFormat(spec) as Format, 'en-US'));
    for (const [values, spec, min] of [[[9960], 'compact', 9950], [[99_600], 'compact', 99_500], [[999_600], 'compact:3', 999_000], [[9960], 'compact', undefined]] as const)
      expect(distinct(crossed([...values], spec, min)), `${spec} ${values} min=${min}`).toBe(true);
    expect(labels([1e-8, 2e-8], 'auto')).toEqual(['0', '0.000001']);
    // Crossing a power of ten below a fixed max, and compact:1 near 100 (#387 review).
    for (const [values, spec, min, max] of [[[-9999, 10], 'compact:1', undefined, 50], [[99.5], 'compact:1', 95, undefined], [[9999], 'compact', 9990, undefined]] as const)
      expect(distinct(crossed([...values], spec, min, max)), `${spec} ${values} ${min} ${max}`).toBe(true);
  });

  it('steps a flat series at a fixed min up by at least 1, and never throws near the numeric limit (#387 review)', () => {
    const at = (values: number[], spec: string, min?: number) => formatScale(values, parseFormat(spec) as Format, min).ticks.map(v => formatNumber(v, parseFormat(spec) as Format, 'en-US'));
    expect(at([5], 'auto', 5)).toEqual(['5', '6']);
    expect(at([0.5], 'plain', 0.5)).toEqual(['0.5', '1.5']);
    expect(at([1e12], 'auto', 1e12)).toEqual(['1,000,000,000,000', '1,000,000,000,001']);
    // Rounding out 1e308 + 7e307 overflowed to infinitely many intervals and threw RangeError.
    for (const values of [[1e308, 1.7e308], [1.7e308], [-1.7e308, 1e308]]) {
      const s = formatScale(values, { kind: 'auto' });
      expect(s.ticks.every(Number.isFinite)).toBe(true);
      expect(s.ticks.length).toBeLessThanOrEqual(7);
    }
    // A hand-edited, unparsable format is drawn with auto's floor, as the runtime formats it.
    expect(scaleFloor('bad', [1, 2])).toBe(scaleFloor({ kind: 'auto' }, [1, 2]));
    // The whole render used to throw for values near the double maximum.
    expect(() => render(LINE('from=y0 next="step(row)" until="row.year >= 4" limit=5', '::series[Big]{value="1e308 + row.year * 7e307"}'))).not.toThrow();
  });

  it('runs from min(0, smallest) to max(0, largest), rounded out to round ticks', () => {
    expect(lineScale([10000, 31382])).toEqual({ lo: 0, hi: 40000, ticks: [0, 10000, 20000, 30000, 40000] });
    expect(lineScale([-1286, 2887])).toEqual({ lo: -2000, hi: 4000, ticks: [-2000, 0, 2000, 4000] });
    expect(lineScale([-5, -1])).toEqual({ lo: -6, hi: 0, ticks: [-6, -4, -2, 0] });
    expect(lineScale([0.1, 0.25])).toEqual({ lo: 0, hi: 0.3, ticks: [0, 0.1, 0.2, 0.3] });
    // All zero: one step up from 0, not an empty scale.
    expect(lineScale([0, 0])).toEqual({ lo: 0, hi: 1, ticks: [0, 1] });
    // An int format never gets two ticks that show the same number.
    expect(lineScale([0, 2], undefined, undefined, 1)).toEqual({ lo: 0, hi: 2, ticks: [0, 1, 2] });
    for (const s of [lineScale([1, 99999]), lineScale([-3, 7]), lineScale([12345.6])]) expect(s.ticks.length - 1).toBeGreaterThanOrEqual(2), expect(s.ticks.length - 1).toBeLessThanOrEqual(6);
  });

  it('fixes an end with min or max, in equal steps from it', () => {
    expect(lineScale([5, 50], 0, 100)).toEqual({ lo: 0, hi: 100, ticks: [0, 25, 50, 75, 100] });
    expect(lineScale([5, 50], undefined, 70)).toEqual({ lo: 0, hi: 70, ticks: [0, 17.5, 35, 52.5, 70] });
    expect(lineScale([-30, 50], undefined, 100)).toEqual({ lo: -50, hi: 100, ticks: [-50, 0, 50, 100] });
    expect(lineScale([1100, 1730], 1000)).toEqual({ lo: 1000, hi: 1800, ticks: [1000, 1200, 1400, 1600, 1800] });
    expect(lineScale([900], 1000)).toEqual({ lo: 1000, hi: 1001, ticks: [1000, 1001] });
  });

  it('places and clamps values, and survives values near the numeric limit', () => {
    const s = lineScale([5], 0, 10);
    expect([scaleAt(5, s), scaleAt(20, s), scaleAt(-3, s)]).toEqual([0.5, 1, 0]);
    const huge = lineScale([-1.7e308, 1.7e308]);
    expect(huge.ticks.every(Number.isFinite)).toBe(true);
    expect(scaleAt(1.7e308, huge)).toBeCloseTo(1);
    expect(scaleAt(0, huge)).toBeCloseTo(0.5);
  });

  // #382 review: every tick finite and strictly increasing, and labels never repeat in the format.
  const sound = (s: ReturnType<typeof lineScale>) => s.ticks.every((t, i) => Number.isFinite(t) && (i === 0 || t > s.ticks[i - 1]!)) && s.lo === s.ticks[0] && s.hi === s.ticks.at(-1);
  it('keeps the top tick finite when rounding out reaches the numeric limit', () => {
    const s = lineScale([-5.67e307, 5.67e307]);
    expect(sound(s)).toBe(true);
    expect(s.lo).toBeLessThanOrEqual(-5.67e307);
    expect(s.hi).toBeGreaterThanOrEqual(5.67e307);
    expect(sound(lineScale([1.7e308], undefined, 1.75e308))).toBe(true);
    expect(sound(lineScale([-1.7e308], -1.75e308))).toBe(true);
  });
  it('keeps a span when a large fixed end is close to the values', () => {
    const s = lineScale([1000000000001], 1000000000000);
    expect(sound(s)).toBe(true);
    expect(scaleAt(1000000000001, s)).toBeGreaterThan(0.5);
    expect(sound(lineScale([1e20], 1e20))).toBe(true);
  });
  it('reduces equal intervals when fixed ends cannot represent intermediate ticks', () => {
    for (const [lo, hi] of [[1e16, 1e16 + 2], [-1e16 - 2, -1e16], [1e16, 1e16 + 4]] as const) {
      const s = lineScale([hi], lo, hi, 1);
      expect(sound(s)).toBe(true);
      expect(s.lo).toBe(lo);
      expect(s.hi).toBe(hi);
      expect(s.ticks).toEqual(hi - lo === 2 ? [lo, hi] : [lo, lo + 2, hi]);
    }
  });
  it('keeps fallback equal ticks distinct with only a fixed minimum', () => {
    const s = lineScale([1e16 + 2], 1e16);
    expect(sound(s)).toBe(true);
    expect(s.ticks).toEqual([1e16, 1e16 + 2]);
  });
  it('never steps by less than the format shows between fixed ends', () => {
    expect(lineScale([1], 0, 2, 1)).toEqual({ lo: 0, hi: 2, ticks: [0, 1, 2] });
    expect(lineScale([0.5], 0, 1, 1)).toEqual({ lo: 0, hi: 1, ticks: [0, 1] });
    expect(lineScale([1], undefined, 2, 1)).toEqual({ lo: 0, hi: 2, ticks: [0, 1, 2] });
    expect(lineScale([1], 0, 3, 1)).toEqual({ lo: 0, hi: 3, ticks: [0, 1, 2, 3] });
    expect(lineScale([1], 0, 100, 1).ticks).toHaveLength(5);
  });
  it('gives values too small for any step a top tick above the bottom one', () => {
    expect(lineScale([5e-324, 5e-324])).toEqual({ lo: 0, hi: 1, ticks: [0, 1] });
  });
});

describe('x labels', () => {
  it('labels about six rows, always the first and the last, never two too close', () => {
    const at = (rows: number[], count: number) => rows.filter((_, i) => xTicks(rows, count)[i]);
    const range = (n: number, step = 1) => Array.from({ length: Math.ceil(n / step) }, (_, i) => i * step);
    expect(at(range(41), 41)).toEqual([0, 8, 16, 24, 32, 40]);
    expect(at(range(11), 11)).toEqual([0, 2, 4, 6, 8, 10]);
    // The last row replaces the label before it when they would be too close.
    expect(at(range(12), 12)).toEqual([0, 3, 6, 11]);
    expect(at(range(31, 5), 31)).toEqual([0, 10, 20, 30]);
    expect(at([0, 5, 10, 13], 14)).toEqual([0, 5, 10, 13]);
    expect(at([0, 5, 10, 12], 13)).toEqual([0, 5, 12]);
    expect(at([0], 1)).toEqual([0]);
    expect(at([0, 1], 2)).toEqual([0, 1]);
    expect(xTicks([], 0)).toEqual([]);
  });
});

describe('drawing', () => {
  const scale = lineScale([0, 10], 0, 10);
  it('draws gridlines, a line per shown series, breaks at gaps and a dot for a lone point', () => {
    const svg = lineDrawing({ count: 5, rows: [0, 1, 2, 3, 4], values: [[0, 5, undefined, 10, 20], [1, 2, 3, 4, 5], [undefined, 4, undefined, undefined, 6]] }, [true, false, true], [3, 1, 2], scale);
    const markup = svgMarkup(svg);
    expect(markup.startsWith('<svg class="active-line-svg" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" focusable="false">')).toBe(true);
    expect(svg.children!.filter(c => c.tag === 'line').map(c => c.attrs.find(a => a[0] === 'y1')![1])).toEqual(['1', '0.75', '0.5', '0.25', '0']);
    const paths = svg.children!.filter(c => c.tag === 'path').map(c => Object.fromEntries(c.attrs));
    // The hidden series has no path; 20 is clamped to max=10.
    expect(paths).toEqual([
      { class: 'active-line-path active-chart-c3', d: 'M0.1 1L0.3 0.5M0.7 0L0.9 0' },
      { class: 'active-line-path active-chart-c2', d: 'M0.3 0.6L0.3 0.6M0.9 0.4L0.9 0.4' },
    ]);
  });

  it('spaces rows by their row number, so every keeps true spacing, and draws a zero line inside the scale', () => {
    const svg = lineDrawing({ count: 11, rows: [0, 5, 10], values: [[-1, 1, 2]] }, [true], [1], lineScale([-1, 2]));
    expect(lineScale([-1, 2]).ticks).toEqual([-1, 0, 1, 2]);
    expect(svg.children!.find(c => c.tag === 'path')!.attrs[1]![1]).toBe('M0.0455 1L0.5 0.3333L0.9545 0');
    expect(svg.children!.filter(c => c.attrs[0]![1] === 'active-line-zero').map(c => c.attrs.find(a => a[0] === 'y1')![1])).toEqual(['0.6667']);
    // The zero line replaces the gridline at 0, so it is not drawn twice.
    expect(svg.children!.filter(c => c.tag === 'line').map(c => c.attrs[0]![1])).toEqual(['active-line-grid', 'active-line-grid', 'active-line-grid', 'active-line-zero']);
  });

  it('writes and parses the values attribute strictly', () => {
    const d = { count: 41, rows: [0, 5, 40], values: [[1.5, undefined, -2e-7], [3, 4, 5]] };
    expect(lineValuesAttribute(d)).toBe('41|0,5,40|1.5,,-2e-7;3,4,5');
    expect(parseLineValues(lineValuesAttribute(d), 2)).toEqual(d);
    for (const bad of [undefined, 5, '', '41|0,5,40|1,2,3', '41|0,5,40|1,2;3,4,5', '0|0|1', '201|0|1', '41|5,0|1,2', '41|0,41|1,2', '41|0|x', '41|0|Infinity', '41|0|1;2;3', '41|0,0|1,2', '41|0| 1', '41|0|1|2'])
      expect(parseLineValues(bad, 2)).toBeUndefined();
  });
});

describe('generatedLine', () => {
  const t: LineTemplate = { x: 'row.year', series: [{ label: 'A', value: 'a', color: 1 }, { label: 'B', value: 'b', color: 2, show: 'on' }] };
  const result = (cells: Result[][], end: RowsResult['end'] = { kind: 'until' }): RowsResult => ({ count: cells.length, shown: cells.map((_, i) => i), cells, end });
  const o = { format: { kind: 'int' } as const, xformat: { kind: 'auto' } as const, locale: 'en-US', limit: 10, hasUntil: true };

  it('can defer the drawing while preserving values, labels, rows and diagnostics', () => {
    const cells = result([[v(0), v(1), v(10)], [v(1), err('boom'), v(20)]]);
    const { drawing, ...expected } = generatedLine(t, cells, [undefined, v(1)], o);
    expect(drawing).toBeDefined();
    const deferred = generatedLine(t, cells, [undefined, v(1)], { ...o, draw: false });
    expect(deferred.drawing).toBeUndefined();
    expect(deferred).toEqual(expected);
  });

  it('breaks a line at an error, shows it in the table and the status line, and never throws', () => {
    const r = generatedLine(t, result([[v(0), v(1), v(10)], [v(1), err('boom'), v(20)], [v(2), v(3), v(Infinity)]]), [undefined, v(1)], o);
    expect(r.problems).toEqual([{ kind: 'value', series: 0, row: 1, message: 'boom' }, { kind: 'value', series: 1, row: 2, message: 'a line value must be a finite number' }]);
    expect(r.status).toBe('⚠ A, row 2: boom');
    expect(r.values).toBe('3|0,1,2|1,,3;10,20,');
    expect(r.rows.map(row => row.children!.map(c => (c as { children: string[] }).children[0]))).toEqual([['0', '1', '10'], ['1', '⚠ boom', '20'], ['2', '3', '⚠ a line value must be a finite number']]);
    expect(svgMarkup(r.drawing!)).toContain('d="M0.1667 0.95L0.1667 0.95M0.8333 0.85L0.8333 0.85"');
  });

  it('removes a hidden series from the drawing, the scale, the legend and the table', () => {
    const r = generatedLine(t, result([[v(0), v(1), v(1000)], [v(1), v(3), v(2000)]]), [undefined, v(0)], o);
    expect(r.shown).toEqual([true, false]);
    expect(r.yLabels.map(p => p.children![0])).toEqual(['3', '2', '1', '0']);
    expect(r.rows[0]!.children![2]).toEqual({ tag: 'td', props: { hidden: true }, children: [''] });
    expect(svgMarkup(r.drawing!).match(/<path/g)).toHaveLength(1);
    expect(r.values).toBe('2|0,1|1,3;,');
    const none = generatedLine({ series: [t.series[1]!] }, result([[v(5)]]), [v(0)], o);
    expect([none.status, none.drawing, none.yLabels]).toEqual(['Nothing to show: every series is hidden.', undefined, []]);
  });

  it('keeps a series shown when its show= fails, and says so', () => {
    const r = generatedLine(t, result([[v(0), v(1), v(2)]]), [undefined, err('nope')], o);
    expect(r.shown).toEqual([true, true]);
    expect(r.status).toBe('⚠ B: show: nope');
  });

  it('labels x with the row number without x=, and reports a failing x once', () => {
    const plain = generatedLine({ series: [t.series[0]!] }, { count: 11, shown: [0, 5, 10], cells: [[v(1)], [v(2)], [v(3)]], end: { kind: 'max' } }, [], { ...o, hasUntil: false });
    expect(plain.rows.map(row => (row.children![0] as { children: string[] }).children[0])).toEqual(['0', '5', '10']);
    expect(plain.xLabels).toHaveLength(11);
    expect(plain.xLabels.filter(p => p.children).map(p => (p.children![0] as { children: string[] }).children[0])).toEqual(['0', '5', '10']);
    const bad = generatedLine(t, result([[err('x1'), v(1), v(1)], [err('x2'), v(2), v(2)]]), [], o);
    expect(bad.problems).toEqual([{ kind: 'x', series: -1, row: 0, message: 'x1' }]);
    expect(bad.xLabels[0]).toEqual({ tag: 'span', children: [{ tag: 'span', children: ['⚠'] }] });
    expect(bad.rows[1]!.children![0]).toEqual({ tag: 'th', props: { scope: 'row', className: ['active-error'] }, children: ['⚠ x2'] });
  });

  it('puts the generator status first', () => {
    const r = generatedLine(t, result([], { kind: 'error', part: 'next', row: 0, message: 'bad' }), [], o);
    expect([r.status, r.values, r.drawing, r.rows]).toEqual(['⚠ next, row 1: bad', undefined, undefined, []]);
  });
});

describe(':::line', () => {
  it('renders a figure with a legend, an aria-hidden plot and a data table for assistive technology', () => {
    const r = render(LINE());
    expect(r.messages).toEqual([]);
    const d = dom(r.html);
    const fig = d.querySelector<HTMLElement>('figure.active-line')!;
    expect(fig.dataset).toMatchObject({ activeChart: 'line', activeRowFrom: 'y0', activeRowNext: 'step(row)', activeRowUntil: 'row.year >= years', activeRowLimit: '10', activeFormat: 'int' });
    expect(fig.dataset.activeLineValues).toBe('4|0,1,2,3|1000,1200,1420,1662.0000000000002;1000,1100,1200,1300');
    expect(fig.querySelector('figcaption')!.textContent).toBe('Balance');
    const key = fig.querySelector('.active-line-key')!;
    expect(key.getAttribute('aria-hidden')).toBe('true');
    expect([...key.querySelectorAll('li')].map(li => [li.textContent, li.getAttribute('data-active-color')])).toEqual([['Balance', '3'], ['Paid', '2']]);
    const plot = fig.querySelector('.active-line-plot')!;
    expect(plot.getAttribute('aria-hidden')).toBe('true');
    expect([...plot.querySelectorAll('.active-line-y > span')].map(s => s.textContent)).toEqual(['2,000', '1,500', '1,000', '500', '0']);
    expect([...plot.querySelectorAll('.active-line-x > span')].map(s => s.textContent)).toEqual(['0', '1', '2', '3']);
    expect(plot.querySelector('.active-line-xlabel')!.textContent).toBe('Year');
    const svg = plot.querySelector('.active-line-graph > svg.active-line-svg')!;
    expect(svg.querySelectorAll('path.active-line-path')).toHaveLength(2);
    expect(svg.querySelector('path')!.getAttribute('class')).toBe('active-line-path active-chart-c3');
    expect(fig.querySelector('details.active-line-toggle > summary')!.textContent).toBe('Show data');
    const table = fig.querySelector('.active-line-data > table')!;
    expect(table.querySelector('caption')!.textContent).toBe('Balance');
    expect([...table.querySelectorAll('thead th')].map(th => [th.getAttribute('scope'), th.textContent, th.getAttribute('data-active-cell')])).toEqual([
      ['col', 'Year', 'row.year'], ['col', 'Balance', 'row.balance'], ['col', 'Paid', 'row.paid'],
    ]);
    expect([...table.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(c => `${c.tagName}:${c.textContent}`))).toEqual([
      ['TH:0', 'TD:1,000', 'TD:1,000'], ['TH:1', 'TD:1,200', 'TD:1,100'], ['TH:2', 'TD:1,420', 'TD:1,200'], ['TH:3', 'TD:1,662', 'TD:1,300'],
    ]);
    expect(table.querySelector('tbody th')!.getAttribute('scope')).toBe('row');
    expect(fig.querySelector<HTMLElement>(':scope > .active-chart-status')!.hidden).toBe(true);
  });

  it('labels x with the row number by default, with a Row header, and keeps the last row with every', () => {
    const d = dom(render(LINE('from=y0 next="step(row)" until="row.year >= 7" limit=20 every=3', '::series[Paid]{value=row.paid}')).html);
    expect([...d.querySelectorAll('thead th')].map(th => th.textContent)).toEqual(['Row', 'Paid']);
    expect([...d.querySelectorAll('tbody th')].map(th => th.textContent)).toEqual(['0', '3', '6', '7']);
    expect(d.querySelectorAll('.active-line-x > span')).toHaveLength(8);
    expect(d.querySelector('.active-line-xlabel')).toBeNull();
    expect(d.querySelector<HTMLElement>('figure')!.dataset.activeLineValues).toBe('8|0,3,6,7|1000,1300,1600,1700');
    expect(d.querySelector('thead th')!.hasAttribute('data-active-cell')).toBe(false);
    // xformat formats the x labels and the row headers; x without xlabel is headed "x".
    const f = dom(render(LINE('from=y0 next="step(row)" until="row.year >= 1" limit=5 x="row.year / 4" xformat=fixed:2', '::series[P]{value=row.paid}')).html);
    expect([...f.querySelectorAll('thead th')].map(th => [th.textContent, th.getAttribute('data-active-format')])).toEqual([['x', 'fixed:2'], ['P', null]]);
    expect([...f.querySelectorAll('tbody th')].map(th => th.textContent)).toEqual(['0.00', '0.25']);
    // A year in x reads 2026, not 2,026, with xformat=plain (#144, #383); compact shortens the value axis.
    const y = dom(render(LINE('from=y0 next="step(row)" until="row.year >= 1" limit=5 x="2026 + row.year" xformat=plain format=compact', '::series[P]{value=row.paid}')).html);
    expect([...y.querySelectorAll('tbody th')].map(th => th.textContent)).toEqual(['2026', '2027']);
    expect([...y.querySelectorAll('.active-line-x span span')].map(s => s.textContent)).toEqual(['2026', '2027']);
    const yLabels = [...y.querySelectorAll('.active-line-y > span')].map(s => s.textContent);
    expect(yLabels.length).toBeGreaterThan(1);
    expect(new Set(yLabels).size).toBe(yLabels.length);
    expect(yLabels.some(t => /K$/.test(t ?? ''))).toBe(true);
  });

  it('breaks a line where a value fails, reports it at the series line, and keeps drawing the rest', () => {
    const body = LINE(undefined, '::series[Per year]{value="row.paid / row.year"}\n::series[Paid]{value=row.paid}');
    expect(messages(body)).toEqual([[9, 'error', 'line "Balance", series "Per year" (row 1): division by zero']]);
    const d = dom(render(body).html);
    expect(d.querySelector('tbody td.active-error')!.textContent).toBe('⚠ division by zero');
    expect(d.querySelector('.active-chart-status')!.textContent).toBe('⚠ Per year, row 1: division by zero');
    expect(d.querySelectorAll('svg path')).toHaveLength(2);
    expect(d.querySelector<HTMLElement>('figure')!.dataset.activeLineValues!.split('|')[2]).toBe(',1100,600,433.3333333333333;1000,1100,1200,1300');
  });

  it('reports a failing x at the chart', () => {
    expect(messages(LINE('from=y0 next="step(row)" until="row.year >= 2" limit=5 x="1 / row.year"', '::series[P]{value=row.paid}'))).toEqual([[8, 'error', 'line "Balance", x (row 1): division by zero']]);
  });

  it('hides a series with show=, live, from the legend, the table, the scale and the drawing', () => {
    const d = dom(render(LINE(undefined, '::series[Balance]{value=row.balance show="fee > 1"}\n::series[Paid]{value=row.paid color=6}')).html);
    expect(d.querySelector<HTMLElement>('.active-line-key li')!.hidden).toBe(true);
    expect(d.querySelector<HTMLElement>('.active-line-key li')!.dataset.activeShow).toBe('fee > 1');
    expect([...d.querySelectorAll<HTMLElement>('thead th')].map(th => th.hidden)).toEqual([false, true, false]);
    expect([...d.querySelectorAll<HTMLElement>('tbody tr:first-child td')].map(td => [td.hidden, td.textContent])).toEqual([[true, ''], [false, '1,000']]);
    expect([...d.querySelectorAll('.active-line-y > span')].map(s => s.textContent)).toEqual(['1,500', '1,000', '500', '0']);
    expect([...d.querySelectorAll('svg path')].map(p => p.getAttribute('class'))).toEqual(['active-line-path active-chart-c6']);
  });

  it('reports a failing show= at its series and keeps the series', () => {
    const body = LINE(undefined, '::series[Balance]{value=row.balance show="1 / (fee - 1)"}');
    expect(messages(body)).toEqual([[9, 'error', 'line "Balance", series "Balance": show: division by zero']]);
    expect(dom(render(body).html).querySelector('.active-chart-status')!.textContent).toBe('⚠ Balance: show: division by zero');
  });

  it('never shows two value labels with the same text, whatever the format', () => {
    const d = dom(render(LINE('from=y0 next="step(row)" until="row.year >= 2" limit=10 format=int', '::series[Y]{value=row.year}')).html);
    // Steps of 0.5 would show 0, 1, 1, 2, 2 with int.
    expect([...d.querySelectorAll('.active-line-y > span')].map(s => s.textContent)).toEqual(['2', '1', '0']);
  });

  it('fixes the scale ends with constant min and max, clamping values beyond them', () => {
    const d = dom(render(LINE('from=y0 next="step(row)" until="row.year >= years" limit=10 min=1000 max=1400 format=int', '::series[B]{value=row.balance}')).html);
    expect([...d.querySelectorAll('.active-line-y > span')].map(s => s.textContent)).toEqual(['1,400', '1,300', '1,200', '1,100', '1,000']);
    expect(d.querySelector<HTMLElement>('figure')!.dataset).toMatchObject({ activeMin: '1000', activeMax: '1400' });
    expect(d.querySelector('svg path')!.getAttribute('d')).toBe('M0.125 1L0.375 0.5L0.625 0L0.875 0');
  });

  it('writes a compact axis in one notation (#408)', () => {
    const axis = (values: number[], spec = 'compact', min?: number, max?: number, locale = 'en-US') => {
      const format = parseFormat(spec) as Format;
      return scaleLabels(formatScale(values, format, min, max).ticks, format, locale);
    };
    // One tick from 1e15 up, or below 1e-6, puts every tick but zero in scientific notation.
    expect(axis([1.2e15])).toEqual(['0', '5E14', '1E15', '1.5E15']);
    expect(axis([], 'compact', 5e-7, 1e-6).every(t => /E-7$|E-6$/.test(t))).toBe(true);
    expect(axis([1.2e15], 'compact', undefined, undefined, 'de-DE')).toEqual(['0', '5E14', '1E15', '1,5E15']);
    // Extra precision for close ends keeps the notation.
    expect(axis([], 'compact', 1e15, 1.001e15)).toEqual(['1E15', '1.001E15']);
    // The notation follows the digits shown: more of them can bring a value under, or back over, the threshold.
    expect(axis([], 'compact', 9.96e-7, 1e-6)).toEqual(['9.96E-7', '1E-6']);
    expect(axis([], 'compact', 9.951e14, 9.952e14)).toEqual(['995.1T', '995.2T']);
    // An axis that fits the locale's words, and other formats, are unchanged.
    expect(axis([1.2e12])).toEqual(['0', '500B', '1T', '1.5T']);
    expect(axis([1.2e15], 'int')[1]).toBe('500,000,000,000,000');
  });

  it('shows fixed ends the format cannot tell apart with more precision (#391)', () => {
    const ends = (spec: string, min: number, max: number, locale = 'en-US') => {
      const format = parseFormat(spec) as Format;
      return scaleLabels(formatScale([min, max], format, min, max).ticks, format, locale);
    };
    // compact: more significant digits, the least that tells them apart.
    expect(ends('compact', 9950, 10050)).toEqual(['9.95K', '10.1K']);
    expect(ends('compact', 1e12, 1e12 + 1e9)).toEqual(['1T', '1.001T']);
    expect(ends('compact', 9950, 10050, 'ru-RU')).toEqual(['9,95\u00a0тыс.', '10,1\u00a0тыс.']);
    // Other formats: more decimals.
    expect(ends('int', 0, 0.4)).toEqual(['0.0', '0.4']);
    expect(ends('fixed:1', 1, 1.04)).toEqual(['1.00', '1.04']);
    expect(ends('auto', 1e-8, 2e-8)).toEqual(['0.00000001', '0.00000002']);
    expect(ends('plain', 2026, 2026.0000001)).toEqual(['2026.0000000', '2026.0000001']);
    expect(ends('pct', 5, 5.01)).toEqual(['5.00%', '5.01%']);
    // Labels that already differ keep the format, even if rounded (0.5 with int reads 1).
    expect(ends('int', 0, 0.5)).toEqual(['0', '1']);
    expect(scaleLabels([1000, 1100, 1200], { kind: 'int' }, 'en-US')).toEqual(['1,000', '1,100', '1,200']);
    // At most 15 digits: ends closer than that stay as close as 15 digits show.
    expect(ends('compact', 1, 1 + 2 ** -50)).toEqual(['1', '1']);
    const d = dom(render(LINE('from=y0 next="step(row)" until="row.year >= years" limit=10 min=9950 max=10050 format=compact', '::series[B]{value=row.balance}')).html);
    expect([...d.querySelectorAll('.active-line-y > span')].map(s => s.textContent)).toEqual(['10.1K', '9.95K']);
    // The data table keeps the chart's format.
    expect(d.querySelector('tbody td')!.textContent).toBe('1K');
  });

  it.each([
    ['from=y0 next="step(row)"', 'a generated line chart needs limit=, the most rows it may make (a whole number from 1 to 200)'],
    ['next="step(row)" limit=5', 'a generated line chart needs from= (the first row) and next= (the row after row), e.g. from=start next="step(row)", or rows= (an array of rows, e.g. rows=years)'],
    ['from=y0 next="step(row)" limit=5 every=9', 'every must be a whole number from 1 to limit'],
    ['from=y0 next="step(row)" limit=5 labels=none', 'line accepts only from, next, rows, until, limit, every, format, min, max, x, xformat and xlabel'],
    ['from=y0 next="step(row)" limit=5 format=nope', 'unknown format "nope" (use auto, int, fixed:N, plain or plain:N without digit grouping, compact or compact:N (1.2K) with N significant digits, percent:N for a fraction or pct:N for a number already in percent, with N from 0 to 15, or 1 to 15 for compact)'],
    ['from=y0 next="step(row)" limit=5 xformat=nope', 'xformat: unknown format "nope" (use auto, int, fixed:N, plain or plain:N without digit grouping, compact or compact:N (1.2K) with N significant digits, percent:N for a fraction or pct:N for a number already in percent, with N from 0 to 15, or 1 to 15 for compact)'],
    ['from=y0 next="step(row)" limit=5 max=0', 'max must be greater than 0 (the scale starts at 0 or below); give min too for a scale below 0'],
    ['from=y0 next="step(row)" limit=5 min=5 max=5', 'min must be less than max'],
    ['from=y0 next="step(row)" limit=5 max=years', 'max needs a finite numeric constant proven within calc limits'],
    ['from=y0 next="step(row)" limit=5 min=1e999', 'min needs a finite numeric constant (invalid number 1e999)'],
    ['from=y0 next="step(row)" limit=5 x=""', 'x needs a calc expression over row, e.g. x=row.year'],
    ['from=y0 next="step(row)" limit=5 xlabel=""', 'xlabel needs text, e.g. xlabel=Year'],
    ['from=y0 next="step(row)" limit=5 x=row.yr', 'line "Balance", x: "row" has no field "yr"; did you mean "year"? It has year, paid, balance'],
    ['from=y0 next="row.year" limit=5', 'line "Balance": next: next must give a record { year, paid, balance }, like from; it gives a number'],
    ['from=row next="step(row)" limit=5', 'line "Balance": from: "row" is the current row; from gives the first row, so it can\'t read row'],
  ])('reports %s at the chart', (attrs, message) => {
    const r = render(LINE(attrs));
    expect(r.messages.map(m => [m.line, m.message])).toEqual([[8, message]]);
    expect(dom(r.html).querySelector('.active-error')!.textContent).toBe(`⚠ ${message}`);
  });

  it.each([
    ['::series[B]{value=row.bal}', 'line "Balance", series "B": "row" has no field "bal"; It has year, paid, balance'],
    ['::series[B]{value=row.balance color=9}', 'series color must be a whole number from 1 to 8'],
    ['::series[B]{value=row.balance width=2}', 'each series needs value= with a calc expression over row, and optionally color= and show='],
    ['::series[B]', 'each series needs value= with a calc expression over row, and optionally color= and show='],
    ['::series[]{value=row.balance}', 'each series needs a nonempty bracket label, e.g. ::series[Balance]{value=row.balance}'],
    ['::series[B]{value=row.balance show=nope}', 'series "B" show: unknown name "nope"'],
    ['::bar[B]{value=row.balance}', 'line children must be ::series[Label]{value=expression}'],
  ])('reports a bad series %s at its line', (series, message) => {
    const r = render(LINE(undefined, series));
    expect(r.messages.map(m => [m.line, m.message])).toEqual([[9, message]]);
  });

  it('needs a title, 1 to 8 series with different labels', () => {
    expect(messages(':::line{from=y0 next="step(row)" limit=5}\n::series[A]{value=1}\n:::\n')).toEqual([[8, 'error', 'line needs a nonempty bracket title, e.g. :::line[Balance over time]']]);
    expect(messages(LINE(undefined, ''))).toEqual([[8, 'error', 'line needs 1 to 8 ::series[Label]{value=expression} lines']]);
    const many = (n: number) => Array.from({ length: n }, (_, i) => `::series[S${i}]{value=row.paid}`).join('\n');
    expect(messages(LINE(undefined, many(8)))).toEqual([]);
    expect(messages(LINE(undefined, many(9)))).toEqual([[17, 'error', 'a line chart has at most 8 series']]);
    expect(messages(LINE(undefined, '::series[A]{value=row.paid}\n::series[A]{value=row.year}'))).toEqual([[10, 'error', 'series "A" appears twice; the series of a line chart need different labels']]);
  });

  it('stops at the limit with a warning, and shows an error that stops the rows', () => {
    expect(messages(LINE('from=y0 next="step(row)" until="row.year >= 50" limit=4', '::series[P]{value=row.paid}'))).toEqual([[8, 'warning', 'line "Balance": until was not reached within limit=4 rows; the rows stop there']]);
    const body = LINE('from=y0 next="step(row)" until="1 / (row.year - 1) > 9" limit=10', '::series[P]{value=row.paid}');
    expect(messages(body)).toEqual([[8, 'error', 'line "Balance": until (row 2): division by zero']]);
    const d = dom(render(body).html);
    expect(d.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(d.querySelector('.active-chart-status')!.textContent).toBe('⚠ until, row 2: division by zero');
  });

  it('counts rows times (series + 1) toward the generated table cells of the document', () => {
    // 200 rows × (8 series + x) = 1,800 cells per chart: two charts and a 400-cell table fit; a 600-cell table between them does not.
    const series = Array.from({ length: 8 }, (_, i) => `::series[S${i}]{value=row.paid}`).join('\n');
    const chart = LINE('from=y0 next="step(row)" limit=200', series);
    const table = (cols: number) => `:::table[T]{from=y0 next="step(row)" limit=200}\n${Array.from({ length: cols }, (_, i) => `::col[C${i}]{value=row.year}`).join('\n')}\n:::\n`;
    expect(MAX_TABLE_CELLS - 2 * 1800).toBe(400);
    expect(render(`${chart}\n${chart}\n${table(2)}`).messages).toEqual([]);
    const over = render(`${chart}\n${table(3)}\n${chart}`);
    expect(over.messages.map(m => m.message)).toEqual(['document exceeds 4000 generated table cells in total (this line chart can show 1800)']);
  });

  it('is refused without room for it in a hidden branch too, and so is a table; every= makes it smaller', () => {
    const series = Array.from({ length: 8 }, (_, i) => `::series[S${i}]{value=row.paid}`).join('\n');
    const chart = (every = '') => LINE(`from=y0 next="step(row)" limit=200${every}`, series);
    const table = `:::table[T]{from=y0 next="step(row)" limit=200}\n::col[A]{value=row.year}\n::col[B]{value=row.year}\n::col[C]{value=row.year}\n:::\n`;
    const after = (...blocks: string[]) => render([chart(), chart(), ...blocks].join('\n')).messages.map(m => m.message);
    const hidden = (block: string) => `::::when[years > 5]\n${block}::::\n`;
    expect(after(hidden(chart()))).toEqual(['document exceeds 4000 generated table cells in total (this line chart can show 1800)']);
    expect(after(hidden(table))).toEqual(['document exceeds 4000 generated table cells in total (this table can show 600)']);
    // 21 of the 200 rows, with 9 cells each.
    expect(after(chart(' every=10'), chart(' every=10'))).toEqual([]);
    expect(after(chart(' every=10'), chart(' every=10'), chart(' every=10'))).toEqual(['document exceeds 4000 generated table cells in total (this line chart can show 189)']);
  });

  it('evaluates no title and no label in a hidden branch', () => {
    const chart = ':::line[T {{1 / (years - 3)}}]{from=y0 next="step(row)" limit=3}\n::series[S {{1 / (fee - 1)}}]{value=row.paid}\n:::\n';
    expect(messages(chart)).toEqual([[8, 'error', 'chart label: 1 / (years - 3): division by zero'], [9, 'error', 'chart label: 1 / (fee - 1): division by zero']]);
    expect(messages(`::::when[years > 5]\n${chart}::::\n`)).toEqual([]);
  });

  it('tells its readers that until= was not reached', () => {
    const status = (attrs: string) => dom(render(LINE(`from=y0 next="step(row)" limit=4${attrs}`, '::series[P]{value=row.paid}')).html).querySelector('.active-chart-status')!.textContent;
    expect([status(''), status(' until="row.year >= 50"')]).toEqual(['', 'Stopped at limit=4 rows; until was not reached.']);
  });

  it('reports why its rows stop before what is known about their number', () => {
    expect(messages(LINE('from=0 rows="range(1, 0)" until="1 / row > 1" limit=3', '::series[P]{value=row}')).map(([, severity, message]) => [severity, message])).toEqual([
      ['error', 'line "Balance": until (row 1): division by zero'], ['warning', 'line "Balance": rows is always an empty array, so only the from row is shown']]);
  });

  it('is not evaluated in a hidden branch, and warns that a document row is hidden', () => {
    const hidden = render(`::::when[years > 5]\n${LINE('from=y0 next="step(row)" until="1 / (years - 3) > 1" limit=5', '::series[P]{value=row.paid}')}::::\n`);
    expect(hidden.messages).toEqual([]);
    const d = dom(hidden.html);
    expect(d.querySelectorAll('tbody tr, svg')).toHaveLength(0);
    expect(d.querySelector<HTMLElement>('figure')!.dataset.activeLineValues).toBeUndefined();
    const shadow = renderActive(`${CALC.replace('y0 =', 'row = 5\ny0 =')}\n${LINE()}`, { locale: 'en-US' });
    expect(shadow.messages.map(m => m.message)).toEqual(['the document defines "row", but inside this line chart\'s next, until and values row is the current row (from still reads the document\'s row); rename the document\'s row to use it there']);
  });

  it('keeps document text as text, and draws its SVG from numbers and fixed class names only', () => {
    const r = render(LINE(undefined, '::series[<img src=x onerror=alert(1)> "q"]{value=row.paid}'));
    expect(r.html).not.toContain('<img');
    const d = dom(r.html);
    expect(d.querySelector('.active-line-key .active-chart-label')!.textContent).toBe('<img src=x onerror=alert(1)> "q"');
    const svg = d.querySelector('svg')!.outerHTML;
    expect(svg.replace(/"[-\d. ML]*"/g, '""').replace(/class="active-line-(svg|grid|zero|path)( active-chart-c\d)?"/g, '')).toMatch(/^(<\/?(svg|line|path)[^<>]*>)+$/);
    // A forged values attribute from the document is dropped by the sanitizer or fails the strict parse.
    expect(parseLineValues('4|0,1,2,3|1,2,3,"><script>;1,2,3,4', 2)).toBeUndefined();
  });

  it('reports an array as a series value, x or show at its line, and never throws (#377)', () => {
    const head = '```calc\nprices = [1, 2, 3]\nfn step(r) r with { i: r.i + 1 }\nr0 = { i: 0 }\n```\n\n';
    const named = (name: string) => `"${name}" is an array; use sum(${name}), len(${name}), mean(${name}), min(${name}) or max(${name}) to get a number from it`;
    const literal = 'this is an array; use sum(…), len(…), mean(…), min(…) or max(…) to get a number from it';
    const lines = (attrs: string, series: string) => renderActive(`${head}:::line[L]{from=r0 next="step(row)" limit=3${attrs}}\n${series}\n:::\n`, { locale: 'en-US' }).messages.map(m => [m.line, m.message]);
    expect(lines('', '::series[A]{value=prices}')).toEqual([[8, `line "L", series "A": ${named('prices')}`]]);
    expect(lines('', '::series[A]{value="[1, 2]"}')).toEqual([[8, `line "L", series "A": ${literal}`]]);
    expect(lines(' x=prices', '::series[A]{value=row.i}')).toEqual([[7, `line "L", x: ${named('prices')}`]]);
    expect(lines(' x="[row.i]"', '::series[A]{value=row.i}')).toEqual([[7, `line "L", x: ${literal}`]]);
    expect(lines('', '::series[A]{value=row.i show=prices}')).toEqual([[8, `series "A" show: ${named('prices')}`]]);
    expect(lines('', '::series[A]{value="sum(prices) + row.i"}')).toEqual([]);
  });

  it('keeps a row of deep shared records bounded (#378 review)', () => {
    const defs = ['a0 = {v: n}'];
    for (let i = 1; i <= 40; i++) defs.push(`a${i} = {x: a${i - 1}, y: a${i - 1}}`);
    const md = `\`\`\`calc\nfn d(n) { ${defs.join('; ')}; {v: n, t: a40} }\n\`\`\`\n\n:::line[Deep]{from="d(1)" next="d(row.v + 1)" until="row.v >= 5" limit=10}\n::series[V]{value=row.v}\n:::\n`;
    const started = Date.now();
    const r = renderActive(md, { locale: 'en-US' });
    expect(Date.now() - started).toBeLessThan(3000);
    expect(r.messages).toEqual([]);
    expect([...dom(r.html).querySelectorAll('tbody td')].map(td => td.textContent)).toEqual(['1', '2', '3', '4', '5']);
  }, 10000);
});

describe('examples', () => {
  it('fees-over-time: the two balances part as the fee compounds, and the no-fee line hides without fees', () => {
    const md = readFileSync(`${process.cwd()}/examples/fees-over-time.md`, 'utf8');
    const r = renderActive(md, { locale: 'en-US' });
    expect(r.messages).toEqual([]);
    const d = dom(r.html);
    const rows = [...d.querySelectorAll('figure.active-line tbody tr')].map(tr => [...tr.children].map(c => c.textContent));
    expect(rows).toHaveLength(31);
    expect(rows[0]).toEqual(['0', '10,000', '10,000', '10,000']);
    expect(rows[30]).toEqual(['30', '342,044', '282,399', '118,000']);
    // The sentence's closed form matches the generated last row.
    expect(d.querySelector('output[data-active-value="net"]')!.textContent).toBe('282,399');
    expect(d.querySelector('output[data-active-value="gross"]')!.textContent).toBe('342,044');
    const noFee = renderActive(md.replace('input fee = 1 in', 'input fee = 0 in'), { locale: 'en-US' });
    const n = dom(noFee.html);
    expect(n.querySelector<HTMLElement>('.active-line-key li')!.hidden).toBe(true);
    expect(n.querySelectorAll('svg path')).toHaveLength(2);
  });

  it('savings-years: the line chart follows the same years as the table', () => {
    const d = dom(renderActive(readFileSync(`${process.cwd()}/examples/savings-years.md`, 'utf8'), { locale: 'en-US' }).html);
    const line = [...d.querySelectorAll('figure.active-line tbody tr')].map(tr => [...tr.children].map(c => c.textContent));
    const table = [...d.querySelectorAll('.active-table tbody tr')].map(tr => [...tr.children].slice(0, 3).map(c => c.textContent));
    expect(line).toEqual(table);
  });
});
