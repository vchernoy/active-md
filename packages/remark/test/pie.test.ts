import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { pieShapes, pieState, pieSvg, pieTexts } from '../src/chart.js';
import { renderActive } from '../src/index.js';

const calc = '```calc\ninput sp = 150 in 0..1000\ninput bonds = 300 in 0..1000\n```\n\n';
const pie = (body: string, attrs = '') => `:::pie[Portfolio]${attrs}\n${body}\n:::\n`;
const three = '::slice[S&P 500]{value=sp}\n::slice[Bonds]{value=bonds}\n::slice[Cash]{value=250}';
const doc = (html: string) => new JSDOM(html).window.document;

it('normalizes weights into shares', () => {
  const state = pieState([{ kind: 'value', value: 150 }, { kind: 'value', value: 300 }, { kind: 'value', value: 250 }]);
  expect(state.kind).toBe('ok');
  if (state.kind !== 'ok') return;
  expect(state.shares.reduce((a, b) => a + b)).toBeCloseTo(1);
  expect(pieTexts(state, 3, 'percent', 0, { kind: 'auto' }, 'en-US').texts).toEqual(['21%', '43%', '36%']);
  expect(pieTexts(state, 3, 'percent', 1, { kind: 'auto' }, 'en-US').texts).toEqual(['21.4%', '42.9%', '35.7%']);
  expect(pieTexts(state, 3, 'value', 0, { kind: 'fixed', digits: 1 }, 'en-US').texts).toEqual(['150.0', '300.0', '250.0']);
  expect(pieTexts(state, 3, 'both', 0, { kind: 'auto' }, 'en-US').texts[0]).toBe('150 (21%)');
  expect(pieTexts(state, 3, 'none', 0, { kind: 'auto' }, 'en-US').texts).toEqual(['', '', '']);
});

it('reports negative, error and all-zero slices', () => {
  expect(pieState([{ kind: 'value', value: 1 }, { kind: 'value', value: -1 }])).toMatchObject({ kind: 'error', index: 1 });
  expect(pieState([{ kind: 'error', message: 'division by zero' }])).toMatchObject({ kind: 'error', index: 0, message: 'division by zero' });
  expect(pieState([{ kind: 'value', value: 0 }, { kind: 'value', value: 0 }])).toEqual({ kind: 'empty' });
  expect(pieTexts({ kind: 'empty' }, 2, 'percent', 0, { kind: 'auto' }).status).toContain('Nothing to show');
});

it('normalizes weights near the numeric limit without overflowing', () => {
  const state = pieState([{ kind: 'value', value: 1e308 }, { kind: 'value', value: 1e308 }]);
  expect(state).toMatchObject({ kind: 'ok', shares: [0.5, 0.5] });
});

it('keeps a nearly full slice visible: two arcs whose endpoints differ', () => {
  const state = pieState([{ kind: 'value', value: 1_000_000 }, { kind: 'value', value: 1 }]);
  if (state.kind !== 'ok') throw new Error('expected ok');
  const [big] = pieShapes(state.shares);
  const arcs = [...big!.d!.matchAll(/A1 1 0 0 1 (-?[\d.]+ -?[\d.]+)/g)].map(m => m[1]);
  expect(arcs).toHaveLength(2);
  expect(arcs[0]).toBe('0 1');
  expect(big!.d!.startsWith('M0 0L0 -1')).toBe(true);
});

it('draws slices clockwise from the top, a full disc for one slice, nothing for zero slices', () => {
  const shapes = pieShapes([0.25, 0, 0.75]);
  expect(shapes.map(s => s.index)).toEqual([0, 2]);
  expect(shapes[0]!.d).toBe('M0 0L0 -1A1 1 0 0 1 1 0Z');
  expect(shapes[1]!.d).toBe('M0 0L1 0A1 1 0 0 1 -0.7071 0.7071A1 1 0 0 1 0 -1Z');
  expect(pieShapes([0, 1])).toEqual([{ index: 1, color: 2, full: true }]);
  expect(pieShapes(Array.from({ length: 10 }, () => 0.1)).map(s => s.color)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 1, 2]);
  expect(pieSvg([1])).toBe('<svg class="active-pie-svg" viewBox="-1 -1 2 2" aria-hidden="true" focusable="false"><circle class="active-chart-slice active-chart-c1" r="1"></circle></svg>');
});

it('renders a captioned figure with an SVG and a legend that is the text alternative', () => {
  const result = renderActive(calc + pie(three), { locale: 'en-US' });
  expect(result.messages).toEqual([]);
  const d = doc(result.html);
  const fig = d.querySelector('figure.active-pie')!;
  expect(fig.querySelector('figcaption')!.textContent).toBe('Portfolio');
  expect(fig.querySelectorAll('svg path')).toHaveLength(3);
  expect(fig.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
  const graphic = fig.querySelector('.active-pie-graphic')!;
  expect(graphic.getAttribute('role')).toBe('img');
  expect(graphic.getAttribute('aria-label')).toBe('Pie chart: Portfolio');
  expect(graphic.contains(fig.querySelector('ul'))).toBe(false);
  expect([...fig.querySelectorAll('li')].map(li => li.textContent)).toEqual(['S&P 50021%', 'Bonds43%', 'Cash36%']);
  expect(fig.querySelector('ul')!.className).toBe('active-chart-legend');
  expect(fig.querySelector('li')!.getAttribute('data-active-slice')).toBe('sp');
  expect(fig.querySelector<HTMLElement>('.active-chart-status')!.hidden).toBe(true);
});

it('supports labels, digits and format', () => {
  const html = renderActive(calc + pie(three, '{labels=both digits=1 format=fixed:0}'), { locale: 'en-US' }).html;
  expect(doc(html).querySelector('li .active-chart-share')!.textContent).toBe('150 (21.4%)');
  expect(html).toContain('data-active-pie-labels="both"');
  expect(html).toContain('data-active-pie-share="percent:1"');
  expect(html).toContain('data-active-format="fixed:0"');
});

it('colors a slice by color= in the SVG and the legend, and by position without it', () => {
  const result = renderActive(calc + pie('::slice[Stocks]{value=sp}\n::slice[Bonds]{value=bonds color=3}\n::slice[Cash]{value=250}'), { locale: 'en-US' });
  expect(result.messages).toEqual([]);
  const d = doc(result.html);
  expect([...d.querySelectorAll('svg path')].map(p => p.getAttribute('class'))).toEqual(['active-chart-slice active-chart-c1', 'active-chart-slice active-chart-c3', 'active-chart-slice active-chart-c3']);
  expect([...d.querySelectorAll('.active-chart-swatch')].map(s => s.className)).toEqual(['active-chart-swatch active-chart-c1', 'active-chart-swatch active-chart-c3', 'active-chart-swatch active-chart-c3']);
  expect(d.querySelector('figure')!.getAttribute('data-active-pie-colors')).toBe('1,3,3');
  expect(pieShapes([0.5, 0.5], [8, 2]).map(s => s.color)).toEqual([8, 2]);
  expect(pieShapes([0.5, 0.5], [99, NaN]).map(s => s.color)).toEqual([1, 2]);
});

it('takes the percentage format as share= (#151), with digits= as a synonym', () => {
  const viaShare = renderActive(calc + pie(three, '{share=percent:1}'), { locale: 'en-US' });
  const viaDigits = renderActive(calc + pie(three, '{digits=1}'), { locale: 'en-US' });
  expect(viaShare.messages).toEqual([]);
  expect(viaShare.html).toBe(viaDigits.html);
  expect(doc(viaShare.html).querySelector('.active-chart-share')!.textContent).toBe('21.4%');
  const plain = renderActive(calc + pie(three, '{share=percent labels=both format=fixed:0}'), { locale: 'en-US' });
  expect(doc(plain.html).querySelector('.active-chart-share')!.textContent).toBe('150 (21%)');
});

it('accepts constant interpolation in slice labels', () => {
  const html = renderActive('```calc\nyear = 2027\n```\n\n' + pie('::slice[Plan {{year}}]{value=1}\n::slice[Other]{value=1}'), { locale: 'en-US' }).html;
  expect(html).toContain('Plan 2,027');
});

it('shows an empty state and no SVG when every slice is 0', () => {
  const result = renderActive(pie('::slice[A]{value=0}\n::slice[B]{value=0}'));
  expect(result.messages).toEqual([]);
  const d = doc(result.html);
  expect(d.querySelector('svg')).toBeNull();
  expect(d.querySelector<HTMLElement>('.active-chart-status')!.hidden).toBe(false);
});

it('reports a negative slice at its position and draws nothing', () => {
  const result = renderActive(calc + pie('::slice[A]{value=sp}\n::slice[B]{value=-5}'));
  expect(result.messages).toHaveLength(1);
  expect(result.messages[0]).toMatchObject({ line: 8, column: 1 });
  expect(result.messages[0]!.message).toContain('slice "B"');
  expect(result.html).not.toContain('<svg');
  expect(doc(result.html).querySelectorAll('li .active-error')).toHaveLength(1);
});

it.each([
  [pie(three, '{kind=donut}'), 'accepts only', 6],
  [pie(three, '{labels=shares}'), 'unknown labels', 6],
  [pie(three, '{digits=1 labels=value}'), 'digits sets', 6],
  [pie(three, '{digits=x}'), 'whole number', 6],
  [pie(three, '{share=percent:1 digits=1}'), 'not both', 6],
  [pie(three, '{share=pct:1}'), 'fraction of the total', 6],
  [pie(three, '{share=fixed:2}'), 'fraction of the total', 6],
  [pie(three, '{share=money}'), 'unknown format', 6],
  [pie(three, '{labels=value share=percent:1}'), 'share sets how percentages', 6],
  [pie(three, '{format=fixed:1}'), 'format sets', 6],
  [pie(three, '{labels=value format=money}'), 'unknown format', 6],
  [':::pie\n::slice[A]{value=1}\n:::\n', 'bracket title', 6],
  [':::pie[T]\n:::\n', '1 to 24', 6],
  [pie(Array.from({ length: 25 }, (_, i) => `::slice[S${i}]{value=1}`).join('\n')), '1 to 24', 6],
  [pie('::option[A]{value=1}'), 'children must be', 6],
  [pie('::slice[A]{value=1 size=2}'), 'optionally color=', 7],
  [pie('::slice[A]{value=1 color=red}'), 'whole number from 1 to 8', 7],
  [pie('::slice[A]{value=1 color=9}'), 'whole number from 1 to 8', 7],
  [pie('::slice[A]{value=1 color=0}'), 'whole number from 1 to 8', 7],
  [pie('::slice[A]{value=1 color=1.5}'), 'whole number from 1 to 8', 7],
  [pie('::slice[A]'), 'needs value=', 7],
  [pie('::slice{value=1}'), 'bracket label', 7],
  [pie('::slice[A]{value=missing}'), 'slice "A"', 7],
])('reports positioned invalid pie %#', (source, text, line) => {
  const result = renderActive(calc + source);
  expect(result.messages).toHaveLength(1);
  expect(result.messages[0]).toMatchObject({ line, column: 1 });
  expect(result.messages[0]!.message).toContain(text);
  expect(result.html).not.toContain('<figure');
});

it('escapes labels and never puts document text into the SVG', () => {
  const result = renderActive(':::pie[<img src=x onerror=alert(1)>]\n::slice[<script>alert(1)</script>]{value=1}\n::slice[B]{value="1"}\n:::\n');
  expect(result.messages).toEqual([]);
  const d = doc(result.html);
  expect(d.querySelectorAll('img,script,[onerror]')).toHaveLength(0);
  expect(d.querySelector('figcaption')!.textContent).toBe('<img src=x onerror=alert(1)>');
  const svg = result.html.slice(result.html.indexOf('<svg'), result.html.indexOf('</svg>'));
  expect(svg).not.toMatch(/alert|script|img/);
});

it('does not evaluate or draw a pie inside a hidden condition', () => {
  const result = renderActive('```calc\ninput show = 0 in 0..1\n```\n\n::::when[show]\n' + pie('::slice[A]{value=1/0}\n::slice[B]{value=1}') + '::::\n');
  expect(result.messages).toEqual([]);
  expect(result.html).toContain('data-active-chart="pie"');
  expect(result.html).not.toContain('<svg');
});
