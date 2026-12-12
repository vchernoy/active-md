import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { barLayout, barState, barSvg, barTexts } from '../src/chart.js';
import { rehypeActiveKatex, rehypeActivePies, renderActive } from '../src/index.js';
import type { Element, Root } from 'hast';

const calc = '```calc\ninput rent = 1200 in 0..5000\ninput food = 600 in 0..5000\n```\n\n';
const bars = (body: string, attrs = '') => `:::bars[Monthly costs]${attrs}\n${body}\n:::\n`;
const three = '::bar[Rent]{value=rent}\n::bar[Food]{value=food}\n::bar[Fun]{value=300 color=3}';
const doc = (html: string) => new JSDOM(html).window.document;

it('lays bars on a scale from 0 to the largest value', () => {
  expect(barLayout([1200, 600, 300])).toEqual({ bars: [{ x: 0, width: 1 }, { x: 0, width: 0.5 }, { x: 0, width: 0.25 }] });
  expect(barLayout([0, 0])).toEqual({ bars: [{ x: 0, width: 0 }, { x: 0, width: 0 }] });
});

it('puts negative values left of a zero line', () => {
  expect(barLayout([300, -100])).toEqual({ bars: [{ x: 0.25, width: 0.75 }, { x: 0, width: 0.25 }], zero: 0.25 });
  expect(barLayout([-2, -1])).toEqual({ bars: [{ x: 0, width: 1 }, { x: 0.5, width: 0.5 }], zero: 1 });
});

it('fixes the scale with max and clamps values beyond it', () => {
  expect(barLayout([50, 150], 100)).toEqual({ bars: [{ x: 0, width: 0.5 }, { x: 0, width: 1 }] });
  expect(barLayout([0], 100)).toEqual({ bars: [{ x: 0, width: 0 }] });
  // A huge value with a tiny max still fills its row (no underflow of the scale).
  expect(barLayout([1e308, 5e-101], 1e-100)).toEqual({ bars: [{ x: 0, width: 1 }, { x: 0, width: 0.5 }] });
});

it('draws a tiny nonzero value as a sliver, inside the row, and 0 as nothing', () => {
  expect(barLayout([1e6, 1, 0])).toEqual({ bars: [{ x: 0, width: 1 }, { x: 0, width: 0.005 }, { x: 0, width: 0 }] });
  expect(barLayout([1e6, -1])).toEqual({ bars: [{ x: 0, width: 1 }, { x: 0, width: 0.005 }], zero: 0 });
  // At the very right of a fixed scale the sliver moves left to stay inside.
  expect(barLayout([1e-9], 1e-9).bars[0]).toEqual({ x: 0, width: 1 });
});

it('keeps values near the numeric limit finite', () => {
  const layout = barLayout([1e308, -1e308]);
  expect(layout).toEqual({ bars: [{ x: 0.5, width: 0.5 }, { x: 0, width: 0.5 }], zero: 0.5 });
});

it('reports evaluation errors and non-finite values at their bar', () => {
  expect(barState([{ kind: 'value', value: 1 }, { kind: 'error', message: 'division by zero' }])).toEqual({ kind: 'error', index: 1, message: 'division by zero' });
  expect(barState([{ kind: 'value', value: Infinity }])).toMatchObject({ kind: 'error', index: 0 });
  const texts = barTexts({ kind: 'error', index: 1, message: 'oops' }, 2, { kind: 'auto' });
  expect(texts).toEqual(['', '⚠ oops']);
  expect(barTexts({ kind: 'ok', values: [1, 2] }, 2, { kind: 'fixed', digits: 1 }, 'en-US')).toEqual(['1.0', '2.0']);
});

it('builds row SVG from numbers and fixed class names only', () => {
  expect(barSvg({ x: 0, width: 0.5 }, 2)).toBe('<svg class="active-bar-svg" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect class="active-chart-bar active-chart-c2" x="0" y="0.15" width="0.5" height="0.7"></rect></svg>');
  expect(barSvg({ x: 0.25, width: 0 }, 1, 0.25)).toBe('<svg class="active-bar-svg" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" focusable="false"><line class="active-bar-zero" x1="0.25" x2="0.25" y1="0" y2="1"></line></svg>');
});

it('renders a captioned figure: a named list of label, bar and value rows', () => {
  const result = renderActive(calc + bars(three, '{format=fixed:0}'), { locale: 'en-US' });
  expect(result.messages).toEqual([]);
  const fig = doc(result.html).querySelector('figure.active-bars')!;
  expect(fig.querySelector('figcaption')!.textContent).toBe('Monthly costs');
  const list = fig.querySelector('ul')!;
  expect(list.className).toBe('active-chart-legend active-bars-list');
  expect(list.getAttribute('aria-label')).toBe('Bar chart: Monthly costs');
  expect(list.getAttribute('role')).toBe('list');
  expect([...fig.querySelectorAll('li')].map(li => li.textContent)).toEqual(['Rent1,200', 'Food600', 'Fun300']);
  expect([...fig.querySelectorAll('rect')].map(r => [r.getAttribute('class'), r.getAttribute('width')])).toEqual([
    ['active-chart-bar active-chart-c1', '1'], ['active-chart-bar active-chart-c1', '0.5'], ['active-chart-bar active-chart-c3', '0.25'],
  ]);
  expect(fig.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
  expect(fig.querySelector('li')!.getAttribute('data-active-bar')).toBe('rent');
  expect(fig.getAttribute('data-active-format')).toBe('fixed:0');
});

it('supports labels=none, max and negative values', () => {
  const html = renderActive(calc + bars('::bar[Score]{value=80}\n::bar[Change]{value=-20}', '{labels=none max=100}'), { locale: 'en-US' }).html;
  const fig = doc(html).querySelector('figure')!;
  // labels=none hides the values visually; they stay in the list for screen readers.
  expect([...fig.querySelectorAll('.active-chart-share')].map(s => [s.textContent, s.className])).toEqual([
    ['80', 'active-chart-share active-visually-hidden'], ['-20', 'active-chart-share active-visually-hidden'],
  ]);
  expect(fig.getAttribute('data-active-bar-max')).toBe('100');
  expect(fig.getAttribute('data-active-bar-labels')).toBe('none');
  expect(fig.querySelectorAll('line.active-bar-zero')).toHaveLength(2);
});

it('accepts a constant calc expression for max', () => {
  const result = renderActive('```calc\nfull = 4 * 25\n```\n\n' + bars('::bar[A]{value=50}', '{max=full}'), { locale: 'en-US' });
  expect(result.messages).toEqual([]);
  expect(doc(result.html).querySelector('rect')!.getAttribute('width')).toBe('0.5');
});

it('shows an evaluation error at the bar, with a positioned message, and draws no bars', () => {
  const result = renderActive(calc + bars('::bar[Rent]{value=rent}\n::bar[Broken]{value="rent / 0"}'), { locale: 'en-US' });
  expect(result.messages).toHaveLength(1);
  expect(result.messages[0]!.message).toMatch(/^bar "Broken": /);
  expect(result.messages[0]!.line).toBe(8);
  const d = doc(result.html);
  expect(d.querySelector('.active-chart-share.active-error')!.textContent).toMatch(/^⚠ /);
  expect(d.querySelector('svg')).toBeNull();
});

it.each([
  ['{labels=pct}', 'unknown labels "pct" (use value or none)'],
  ['{digits=1}', 'bars accepts only labels, format, max, direction and stack'],
  ['{labels=none format=fixed}', 'format sets how values are shown; it needs labels=value'],
  ['{format=nope}', 'unknown format'],
  ['{max=0}', 'max must be greater than 0'],
  ['{max=rent}', 'max needs a finite numeric constant'],
])('rejects bad chart attributes: %s', (attrs, message) => {
  const result = renderActive(calc + bars(three, attrs));
  expect(result.messages[0]!.message).toContain(message);
  expect(result.messages[0]!.line).toBe(6);
  expect(doc(result.html).querySelector('figure')).toBeNull();
});

it.each([
  [':::bars\n::bar[A]{value=1}\n:::\n', 'bars needs a nonempty bracket title'],
  [':::bars[T]\n:::\n', 'bars needs 1 to 24 bars'],
  [`:::bars[T]\n${Array.from({ length: 25 }, (_, i) => `::bar[B${i}]{value=1}`).join('\n')}\n:::\n`, 'bars needs 1 to 24 bars'],
  [':::bars[T]\n::slice[A]{value=1}\n:::\n', 'bars children must be ::bar[label]{value=expression}'],
  [':::bars[T]\n::bar[A]\n:::\n', 'each bar needs value='],
  [':::bars[T]\n::bar[A]{value=1 size=2}\n:::\n', 'each bar needs value='],
  [':::bars[T]\n::bar[A]{value=1 color=9}\n:::\n', 'bar color must be a whole number from 1 to 8'],
  [':::bars[T]\n::bar[]{value=1}\n:::\n', 'each bar needs a nonempty bracket label'],
  [':::bars[T]\n::bar[A]{value="1 +"}\n:::\n', 'bar "A": '],
])('rejects a malformed chart: %#', (md, message) => {
  const result = renderActive(md);
  expect(result.messages[0]!.message).toContain(message);
  expect(doc(result.html).querySelector('figure')).toBeNull();
});

it('does not evaluate bars inside a hidden when', () => {
  const md = '```calc\ninput on = 0 in 0..1\n```\n\n::::when[on]\n:::bars[T]\n::bar[A]{value="1 / 0"}\n:::\n::::\n';
  const result = renderActive(md);
  expect(result.messages).toEqual([]);
  const fig = doc(result.html).querySelector('figure')!;
  expect(fig.getAttribute('data-active-bar-values')).toBeNull();
  expect(fig.querySelector('svg')).toBeNull();
});

it('keeps label text out of the SVG and survives sanitizing', () => {
  const result = renderActive(bars('::bar[<img src=x onerror=alert(1)>]{value=1}'));
  expect(result.html).not.toContain('<img');
  const svg = doc(result.html).querySelector('svg')!.outerHTML;
  expect(svg).not.toContain('img');
});

it('draws server bars in rehypeActivePies, not in the math plugin', () => {
  const tree = (): Root => {
    const row = (expr: string): Element => ({ type: 'element', tagName: 'li', properties: { dataActiveBar: expr, dataActiveBarColor: '2' }, children: [
      { type: 'element', tagName: 'span', properties: { className: ['active-bar-track'] }, children: [] },
    ] });
    return { type: 'root', children: [{ type: 'element', tagName: 'figure', properties: { dataActiveChart: 'bars', dataActiveBarValues: '2,1' }, children: [
      { type: 'element', tagName: 'ul', properties: {}, children: [row('a'), row('b')] },
    ] }] };
  };
  const track = (t: Root) => (((t.children[0] as Element).children[0] as Element).children[0] as Element).children[0] as Element;
  const math = tree();
  rehypeActiveKatex()(math);
  expect(track(math).children).toEqual([]);
  const charts = tree();
  rehypeActivePies()(charts);
  expect((track(charts).children[0] as unknown as { value: string }).value).toContain('active-chart-c2');
});

it('draws nothing on the server when the rows and values disagree', () => {
  const t: Root = { type: 'root', children: [{ type: 'element', tagName: 'figure', properties: { dataActiveChart: 'bars', dataActiveBarValues: '1,2' }, children: [
    { type: 'element', tagName: 'ul', properties: {}, children: [{ type: 'element', tagName: 'li', properties: {}, children: [
      { type: 'element', tagName: 'span', properties: { className: ['active-bar-track'] }, children: [] },
    ] }] },
  ] }] };
  rehypeActivePies()(t);
  expect(JSON.stringify(t)).not.toContain('raw');
});
