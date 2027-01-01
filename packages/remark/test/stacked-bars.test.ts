import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { barRect, barSvg, pieState, pieTexts, shownBarLayout, shownBy, stackLayout, stackState, stackSvg, stackTexts, zeroLine } from '../src/chart.js';
import { renderActive } from '../src/index.js';

const doc = (html: string) => new JSDOM(html).window.document;
const v = (value: number) => ({ kind: 'value' as const, value });
const all = (rows: number[][]) => rows.map(row => row.map(() => true));

describe('layout and texts (#364)', () => {
  it('shows an item unless show= is 0; an error keeps it shown', () => {
    expect([shownBy(undefined), shownBy(v(1)), shownBy(v(-2)), shownBy(v(0)), shownBy({ kind: 'error', message: 'x' })]).toEqual([true, true, true, false, true]);
  });

  it('lays out only the shown plain bars', () => {
    expect(shownBarLayout([100, 400, 50], undefined, [true, false, true])).toEqual({ bars: [{ x: 0, width: 1 }, undefined, { x: 0, width: 0.5 }] });
    expect(shownBarLayout([100, -400], undefined, [true, false])).toEqual({ bars: [{ x: 0, width: 1 }, undefined] });
    expect(shownBarLayout([1, 2], undefined)).toEqual({ bars: [{ x: 0, width: 0.5 }, { x: 0, width: 1 }] });
  });

  it('stacks segments from 0 on one scale', () => {
    expect(stackLayout([[1, 1], [2, 2]], all([[1, 1], [2, 2]]), 'sum')).toEqual({ bars: [
      [{ segment: 0, x: 0, width: 0.25 }, { segment: 1, x: 0.25, width: 0.25 }],
      [{ segment: 0, x: 0, width: 0.5 }, { segment: 1, x: 0.5, width: 0.5 }],
    ] });
  });

  it('stacks negative segments down from 0, with a zero line', () => {
    const layout = stackLayout([[3, -1, 1], [-2, 0, 0]], all([[3, -1, 1], [-2, 0, 0]]), 'sum');
    // Scale -2..4: zero at 1/3. Bar 1 goes up to 4 and down to -1; bar 2 down to -2. A zero segment isn't drawn.
    expect(layout).toEqual({ zero: 0.3333, bars: [
      [{ segment: 0, x: 0.3333, width: 0.5 }, { segment: 1, x: 0.1667, width: 0.1666 }, { segment: 2, x: 0.8333, width: 0.1667 }],
      [{ segment: 0, x: 0, width: 0.3333 }],
    ] });
  });

  it('cuts a stack at max and leaves hidden segments out of the scale', () => {
    expect(stackLayout([[60, 60]], [[true, true]], 'sum', 100)).toEqual({ bars: [[{ segment: 0, x: 0, width: 0.6 }, { segment: 1, x: 0.6, width: 0.4 }]] });
    expect(stackLayout([[1, 3], [2, 2]], [[true, false], [true, true]], 'sum')).toEqual({ bars: [
      [{ segment: 0, x: 0, width: 0.25 }],
      [{ segment: 0, x: 0, width: 0.5 }, { segment: 1, x: 0.5, width: 0.5 }],
    ] });
    expect(stackLayout([[0, 0]], [[true, true]], 'sum')).toEqual({ bars: [[]] });
  });

  it('normalizes each bar to 100% with stack=percent', () => {
    expect(stackLayout([[1, 3], [5, 5], [0, 0]], all([[1, 3], [5, 5], [0, 0]]), 'percent')).toEqual({ bars: [
      [{ segment: 0, x: 0, width: 0.25 }, { segment: 1, x: 0.25, width: 0.75 }],
      [{ segment: 0, x: 0, width: 0.5 }, { segment: 1, x: 0.5, width: 0.5 }],
      [],
    ] });
    expect(stackLayout([[1, 3]], [[false, true]], 'percent')).toEqual({ bars: [[{ segment: 1, x: 0, width: 1 }]] });
  });

  it('keeps values near the numeric limit finite', () => {
    expect(stackLayout([[1e308, 1e308]], [[true, true]], 'sum').bars[0]).toEqual([{ segment: 0, x: 0, width: 0.5 }, { segment: 1, x: 0.5, width: 0.5 }]);
    expect(stackLayout([[1e308, 1e308]], [[true, true]], 'percent').bars[0]).toEqual([{ segment: 0, x: 0, width: 0.5 }, { segment: 1, x: 0.5, width: 0.5 }]);
    expect(stackTexts({ kind: 'ok', values: [[1e308, 1e308]] }, [[true, true]], ['A', 'B'], 'percent', { kind: 'auto' }, 'en-US').parts[0]![1]).toContain('(50%)');
  });

  it('reports errors at the segment, and only for shown segments', () => {
    expect(stackState([[v(1), { kind: 'error', message: 'oops' }]], [[true, true]], 'sum')).toEqual({ kind: 'error', bar: 0, segment: 1, message: 'oops' });
    expect(stackState([[v(1), { kind: 'error', message: 'oops' }]], [[true, false]], 'sum')).toEqual({ kind: 'ok', values: [[1, 0]] });
    expect(stackState([[v(Infinity)]], [[true]], 'sum')).toMatchObject({ kind: 'error', message: 'a segment value must be a finite number' });
    expect(stackState([[v(1)], [v(-5)]], [[true], [true]], 'percent')).toEqual({ kind: 'error', bar: 1, segment: 0, message: 'stack=percent needs values of 0 or more (got -5)' });
    expect(stackState([[v(-5)]], [[true]], 'sum')).toEqual({ kind: 'ok', values: [[-5]] });
  });

  it('writes each bar\'s text alternative and total, leaving hidden items out', () => {
    const state = stackState([[v(70000), v(45000), v(12000)], [v(1), v(2), v(3)]], [[true, true, true], [false, false, false]], 'sum');
    const shown = [[true, false, true], [false, false, false]];
    expect(stackTexts(state, shown, ['Contributed', 'Growth', 'Lost to fees'], 'sum', { kind: 'int' }, 'en-US')).toEqual({
      totals: ['82,000', ''],
      parts: [['Contributed 70,000', '', ', Lost to fees 12,000'], ['', '', '']],
    });
    expect(stackTexts({ kind: 'ok', values: [[1, 3]] }, [[true, true]], ['A', 'B'], 'percent', { kind: 'fixed', digits: 1 }, 'en-US')).toEqual({
      totals: ['4.0'], parts: [['A 1.0 (25%)', ', B 3.0 (75%)']],
    });
    expect(stackTexts({ kind: 'error', bar: 1, segment: 0, message: 'oops' }, [[true], [true]], ['A'], 'sum', { kind: 'auto' })).toEqual({ totals: ['', '⚠ A: oops'], parts: [[''], ['']] });
  });

  it('draws columns upward from the same layout, with the zero line across', () => {
    expect(barRect({ x: 0.25, width: 0.5 }, 'up')).toEqual({ x: 0.15, y: 0.25, width: 0.7, height: 0.5 });
    expect(barRect({ x: 0.25, width: 0.5 })).toEqual({ x: 0.25, y: 0.15, width: 0.5, height: 0.7 });
    expect(zeroLine(0.25, 'up')).toEqual({ x1: 0, x2: 1, y1: 0.75, y2: 0.75 });
    // The plain horizontal SVG is unchanged from 0.17.
    expect(barSvg({ x: 0, width: 0.5 }, 2)).toBe('<svg class="active-bar-svg" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect class="active-chart-bar active-chart-c2" x="0" y="0.15" width="0.5" height="0.7"></rect></svg>');
    expect(barSvg({ x: 0, width: 0.5 }, 2, 0.25, 'up')).toContain('<rect class="active-chart-bar active-chart-c2" x="0.15" y="0.5" width="0.7" height="0.5"></rect><line class="active-bar-zero" x1="0" x2="1" y1="0.75" y2="0.75"></line>');
    expect(stackSvg([{ x: 0, width: 0.5, color: 1 }, { x: 0.5, width: 0, color: 2 }], undefined)).toContain('<rect class="active-chart-bar active-chart-segment active-chart-c1" x="0" y="0.15" width="0.5" height="0.7"></rect></svg>');
  });

  it('leaves hidden slices out of a pie', () => {
    const state = pieState([v(1), v(3), { kind: 'error', message: 'x' }], [true, true, false]);
    expect(state).toEqual({ kind: 'ok', values: [1, 3, 0], shares: [0.25, 0.75, 0] });
    expect(pieTexts(state, 3, 'both', 0, { kind: 'auto' }, 'en-US', [true, true, false]).texts).toEqual(['1 (25%)', '3 (75%)', '']);
    expect(pieState([v(1)], [false])).toEqual({ kind: 'empty' });
  });
});

const calc = '```calc\ninput a = 70 in -100..100\ninput fee = 1 in 0..1\n```\n\n';
const chart = (attrs: string, body: string) => `:::bars[Money]${attrs}\n${body}\n:::\n`;
const stacked = [
  '::bar[10 years]',
  '::segment[Contributed]{value=a color=1}',
  '::segment[Growth]{value=45 color=2}',
  '::segment[Lost to fees]{value=12 color=6 show="fee > 0"}',
  '::bar[20 years]',
  '::segment[Contributed]{value=140}',
  '::segment[Growth]{value=120}',
  '::segment[Lost to fees]{value=30 show="fee > 0"}',
].join('\n');

describe('stacked and vertical bars in the plugin (#364)', () => {
  it('renders a stacked chart: one row per bar with its text alternative, a total and one legend', () => {
    const result = renderActive(calc + chart('{format=int}', stacked), { locale: 'en-US' });
    expect(result.messages).toEqual([]);
    const fig = doc(result.html).querySelector('figure.active-bars')!;
    expect(fig.className).toBe('active-chart active-bars active-bars-stacked');
    expect(fig.getAttribute('data-active-bar-stack')).toBe('sum');
    expect(fig.getAttribute('data-active-bar-values')).toBe('70,45,12;140,120,30');
    const list = fig.querySelector('ul.active-bars-list')!;
    expect(list.getAttribute('aria-label')).toBe('Bar chart: Money');
    expect([...list.querySelectorAll(':scope > li')].map(li => li.textContent)).toEqual([
      '10 years: Contributed 70, Growth 45, Lost to fees 12; total 127',
      '20 years: Contributed 140, Growth 120, Lost to fees 30; total 290',
    ]);
    const share = list.querySelector('.active-chart-share')!;
    expect(share.className).toBe('active-chart-share');
    expect(list.querySelector('.active-bar-parts')!.className).toBe('active-bar-parts active-visually-hidden');
    // Segments drawn bottom to top in their colors, on one scale (the tallest stack fills the track).
    const rects = [...fig.querySelectorAll('li')[1]!.querySelectorAll('rect')].map(r => [r.getAttribute('class'), r.getAttribute('x'), r.getAttribute('width')]);
    expect(rects).toEqual([
      ['active-chart-bar active-chart-segment active-chart-c1', '0', '0.4828'],
      ['active-chart-bar active-chart-segment active-chart-c2', '0.4828', '0.4138'],
      ['active-chart-bar active-chart-segment active-chart-c6', '0.8966', '0.1034'],
    ]);
    const key = fig.querySelector('ul.active-bars-key')!;
    expect(key.getAttribute('aria-hidden')).toBe('true');
    expect([...key.querySelectorAll('li')].map(li => [li.textContent, li.querySelector('.active-chart-swatch')!.className])).toEqual([
      ['Contributed', 'active-chart-swatch active-chart-c1'], ['Growth', 'active-chart-swatch active-chart-c2'], ['Lost to fees', 'active-chart-swatch active-chart-c6'],
    ]);
    // A segment without color= in a later bar takes its legend color.
    expect(fig.querySelectorAll('li')[1]!.querySelector('[data-active-segment="140"]')!.getAttribute('data-active-color')).toBe('1');
  });

  it('hides an item whose show= is 0: drawing, legend and text', () => {
    const result = renderActive(calc.replace('fee = 1', 'fee = 0') + chart('{format=int}', stacked), { locale: 'en-US' });
    expect(result.messages).toEqual([]);
    const fig = doc(result.html).querySelector('figure')!;
    expect([...fig.querySelectorAll('.active-bars-list > li')].map(li => li.textContent)).toEqual([
      '10 years: Contributed 70, Growth 45; total 115',
      '20 years: Contributed 140, Growth 120; total 260',
    ]);
    expect(fig.querySelectorAll('[data-active-segment][hidden]')).toHaveLength(2);
    expect(fig.querySelectorAll('.active-bars-list rect')).toHaveLength(4);
    expect([...fig.querySelectorAll('.active-bars-key li')].map(li => li.hasAttribute('hidden'))).toEqual([false, false, true]);
  });

  it('hides a whole bar with show= and rescales the others', () => {
    const md = calc + chart('', '::bar[A]{value=10}\n::bar[B]{value=40 show="fee == 0"}\n::bar[C]{value=20 color=3 show=fee}');
    const result = renderActive(md, { locale: 'en-US' });
    expect(result.messages).toEqual([]);
    const items = [...doc(result.html).querySelectorAll('li')];
    expect(items.map(li => [li.hasAttribute('hidden'), li.getAttribute('data-active-show')])).toEqual([[false, null], [true, 'fee == 0'], [false, 'fee']]);
    expect(items[1]!.querySelector('svg')).toBeNull();
    expect(items[1]!.querySelector('.active-chart-share')!.textContent).toBe('');
    expect(items.map(li => li.querySelector('rect')?.getAttribute('width') ?? null)).toEqual(['0.5', null, '1']);
  });

  it('draws vertical columns with direction=up, negatives below a zero line', () => {
    const result = renderActive(calc.replace('a = 70', 'a = -25') + chart('{direction=up}', '::bar[A]{value=a}\n::bar[B]{value=75}'), { locale: 'en-US' });
    expect(result.messages).toEqual([]);
    const fig = doc(result.html).querySelector('figure')!;
    expect(fig.className).toBe('active-chart active-bars active-bars-up');
    expect(fig.getAttribute('data-active-bar-direction')).toBe('up');
    const rects = [...fig.querySelectorAll('rect')].map(r => ['x', 'y', 'width', 'height'].map(n => r.getAttribute(n)));
    expect(rects).toEqual([['0.15', '0.75', '0.7', '0.25'], ['0.15', '0', '0.7', '0.75']]);
    expect([...fig.querySelectorAll('line')].map(l => [l.getAttribute('y1'), l.getAttribute('x2')])).toEqual([['0.75', '1'], ['0.75', '1']]);
  });

  it('keeps plain right-pointing bars unchanged when direction=right is explicit', () => {
    const body = '::bar[A]{value=10}\n::bar[B]{value=20}';
    expect(renderActive(calc + chart('{direction=right}', body)).html).toBe(renderActive(calc + chart('', body)).html);
  });

  it('supports stack=percent and labels=value', () => {
    const md = calc + chart('{stack=percent labels=value}', '::bar[A]\n::segment[X]{value=1}\n::segment[Y]{value=3}\n::bar[B]\n::segment[X]{value=0}\n::segment[Y]{value=0}');
    const result = renderActive(md, { locale: 'en-US' });
    expect(result.messages).toEqual([]);
    const fig = doc(result.html).querySelector('figure')!;
    expect(fig.querySelector('.active-bar-parts')!.className).toBe('active-bar-parts');
    expect(fig.querySelector('.active-chart-share')!.className).toBe('active-chart-share active-visually-hidden');
    expect(fig.querySelector('li')!.textContent).toBe('A: X 1 (25%), Y 3 (75%); total 4');
    expect([...fig.querySelectorAll('li')[0]!.querySelectorAll('rect')].map(r => r.getAttribute('width'))).toEqual(['0.25', '0.75']);
    expect(fig.querySelectorAll('li')[1]!.querySelectorAll('rect')).toHaveLength(0);
  });

  it('reports a negative value with stack=percent at its segment', () => {
    const md = calc.replace('a = 70', 'a = -5') + chart('{stack=percent}', '::bar[A]\n::segment[X]{value=1}\n::segment[Y]{value=a}');
    const result = renderActive(md, { locale: 'en-US' });
    expect(result.messages.map(m => [m.line, m.message])).toEqual([[9, 'bar "A", segment "Y": stack=percent needs values of 0 or more (got -5)']]);
    const d = doc(result.html);
    expect(d.querySelector('.active-chart-share.active-error')!.textContent).toBe('⚠ Y: stack=percent needs values of 0 or more (got -5)');
    expect(d.querySelector('svg')).toBeNull();
  });

  it('reports a show= evaluation error at its line and keeps the item shown', () => {
    const md = calc + chart('', '::bar[A]{value=10}\n::bar[B]{value=20 show="1 / 0"}') + '\n' + chart('', '::bar[A]\n::segment[X]{value=1 show="1 / 0"}') + '\n:::pie[P]\n::slice[S]{value=1 show="1 / 0"}\n:::\n';
    const result = renderActive(md, { locale: 'en-US' });
    expect(result.messages.map(m => [m.line, m.message.replace(/: show: .*/, ': show: …')])).toEqual([
      [8, 'bar "B": show: …'], [13, 'bar "A", segment "X": show: …'], [17, 'slice "S": show: …'],
    ]);
    const d = doc(result.html);
    expect([...d.querySelectorAll('.active-error')].map(e => e.textContent!.replace(/show: .*/, 'show: …'))).toEqual(['⚠ show: …', '⚠ X: show: …', '⚠ show: …']);
    expect(d.querySelectorAll('[hidden]:not(.active-chart-status)')).toHaveLength(0);
    expect(d.querySelectorAll('rect')).toHaveLength(3);
    expect(d.querySelector('.active-pie svg circle')).not.toBeNull();
  });

  it('names a segment by the current text of its label in the ⚠ note of a failed show=, and by its source in the message', () => {
    const result = renderActive('```calc\ninput n = 3 in 0..10\n```\n\n' + chart('', '::bar[A]\n::segment[X]{value=1}\n::segment[Y {{n | fixed:1}}]{value=2 show="1 / (n - 3)"}'), { locale: 'en-US' });
    expect(result.messages.map(m => [m.line, m.message])).toEqual([[8, 'bar "A", segment "Y {{n | fixed:1}}": show: division by zero']]);
    const row = doc(result.html).querySelector('.active-bars-list > li')!;
    expect(row.querySelector('.active-chart-share.active-error')!.textContent).toBe('⚠ Y 3.0: show: division by zero');
  });

  it.each([
    ['{stack=sum}', '::bar[A]{value=1}', 6, 'stack needs stacked bars'],
    ['{stack=grouped}', stacked, 6, 'unknown stack "grouped" (use sum or percent)'],
    ['{direction=down}', '::bar[A]{value=1}', 6, 'unknown direction "down" (use right or up)'],
    ['{labels=total}', '::bar[A]{value=1}', 6, 'labels=total needs stacked bars'],
    ['{labels=percent}', stacked, 6, 'unknown labels "percent" (use total, value or none)'],
    ['{stack=percent max=100}', stacked, 6, 'max has no effect with stack=percent'],
    ['', '::segment[X]{value=1}\n::bar[A]{value=1}', 7, 'a ::segment belongs to the ::bar line above it'],
    ['', '::bar[A]{value=1}\n::bar[B]\n::segment[X]{value=1}', 7, 'bar "A" has no ::segment lines'],
    ['', '::bar[A]{value=1}\n::segment[X]{value=1}', 7, 'bar "A" has value= and ::segment lines'],
    ['', '::bar[A]{color=2}\n::segment[X]{value=1}', 7, 'bar "A" has segments, so it takes only show='],
    ['', '::bar[A]\n::segment[X]{value=1}\n::segment[X]{value=2}', 9, 'segment "X" appears twice in bar "A"'],
    ['', '::bar[A]\n::segment[X]{value=1}\n::segment[Y]{value=2}\n::bar[B]\n::segment[Y]{value=1}\n::segment[X]{value=2}', 11, 'bar "B" must have the same segments as bar "A", in the same order (X, Y)'],
    ['', '::bar[A]\n::segment[X]{value=1}\n::segment[Y]{value=2}\n::bar[B]\n::segment[X]{value=1}', 10, 'bar "B" must have the same segments as bar "A"'],
    ['', '::bar[A]\n::segment[X]{value=1}\n::bar[B]\n::segment[X]{value=1}\n::segment[Y]{value=2}', 9, 'bar "B" must have the same segments as bar "A"'],
    ['', '::bar[A]\n::segment[X]{value=1 color=2}\n::bar[B]\n::segment[X]{value=1 color=3}', 10, 'segment "X" has color 3 here but color 2 in bar "A"'],
    ['', '::bar[A]\n::segment[X]{value=1 color=9}', 8, 'segment color must be a whole number from 1 to 8'],
    ['', '::bar[A]\n::segment[X]{size=1}', 8, 'each segment needs value='],
    ['', '::bar[A]\n::segment[]{value=1}', 8, 'each segment needs a nonempty bracket label'],
    ['', '::bar[A]\n::segment[X]{value="1 +"}', 8, 'bar "A", segment "X": '],
    ['', '::bar[A]\n::segment[X]{value=1 show="1 +"}', 8, 'bar "A", segment "X" show: '],
    ['', '::bar[A]{value=1 show=""}', 7, 'bar "A" show needs a calc expression'],
    ['', `::bar[A]\n${Array.from({ length: 9 }, (_, i) => `::segment[S${i}]{value=1}`).join('\n')}`, 16, 'bar "A" has 9 segments; a bar has at most 8'],
  ])('reports a positioned error: %s %#', (attrs, body, line, message) => {
    const result = renderActive(calc + chart(attrs, body));
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]!.message).toContain(message);
    expect(result.messages[0]!.line).toBe(line);
    expect(doc(result.html).querySelector('figure')).toBeNull();
    expect(doc(result.html).querySelector('.active-error')!.textContent).toContain(message);
  });

  it('suggests ::bar lines for a :::bar container', () => {
    const result = renderActive('::::bars[T]\n:::bar[A]\n::segment[X]{value=1}\n:::\n::::\n');
    expect(result.messages.map(m => [m.line, m.message])).toEqual([[2, 'write a stacked bar as a ::bar[Label] line followed by its ::segment lines, not as a :::bar container']]);
  });

  it('limits bars and segments per document, counting hidden branches and only rendered charts', () => {
    const big = (n: number) => chart('', Array.from({ length: 24 }, (_, b) => `::bar[B${b}]\n${Array.from({ length: n }, (_, s) => `::segment[S${s}]{value=1}`).join('\n')}`).join('\n'));
    // 10 charts of 24 × 8 = 1,920; a plain chart of 24 bars brings it to 1,944; the next stacked one goes past 2,000.
    const ok = Array.from({ length: 10 }, () => big(8)).join('\n') + '\n' + chart('', Array.from({ length: 24 }, (_, i) => `::bar[P${i}]{value=1}`).join('\n'));
    expect(renderActive(ok).messages).toEqual([]);
    const over = renderActive(ok + '\n' + big(3));
    expect(over.messages.map(m => m.message)).toEqual(['document exceeds 2000 bars and segments in total']);
    expect(over.messages[0]!.line).toBe(ok.split('\n').length + 1);
    // A chart refused for another reason uses none of the budget; a hidden branch still counts and reports.
    const refused = Array.from({ length: 10 }, () => big(8)).join('\n') + '\n' + chart('{labels=nope}', '::bar[A]{value=1}') + '\n' + chart('', Array.from({ length: 24 }, (_, i) => `::bar[P${i}]{value=1}`).join('\n'));
    expect(renderActive(refused).messages.map(m => m.message)).toEqual([expect.stringContaining('unknown labels')]);
    const hidden = '```calc\non = 0\n```\n\n' + Array.from({ length: 10 }, () => big(8)).join('\n') + '\n::::when[on]\n' + big(4) + '::::\n';
    expect(renderActive(hidden).messages.map(m => m.message)).toEqual(['document exceeds 2000 bars and segments in total']);
  }, 15000);

  it('keeps labels out of the SVG and the data attributes through sanitizing', () => {
    const result = renderActive(chart('', '::bar[<img src=x onerror=alert(1)>]\n::segment[<b>x</b>]{value=1 show=1}'));
    expect(result.html).not.toContain('<img');
    const d = doc(result.html);
    expect(d.querySelector('svg')!.outerHTML).not.toContain('img');
    expect(d.querySelector('[data-active-segment]')!.getAttribute('data-active-show')).toBe('1');
  });

  it('does not evaluate a stacked chart inside a hidden when', () => {
    const md = '```calc\ninput on = 0 in 0..1\n```\n\n::::when[on]\n' + chart('', '::bar[A]{show="1 / 0"}\n::segment[X]{value="1 / 0" show="1 / 0"}') + '::::\n';
    const result = renderActive(md);
    expect(result.messages).toEqual([]);
    const fig = doc(result.html).querySelector('figure')!;
    expect(fig.getAttribute('data-active-bar-values')).toBeNull();
    expect(fig.querySelector('svg')).toBeNull();
  });
});

describe('show= inside a hidden when (#366 review)', () => {
  it('keeps an invalid expression for the runtime without reporting it yet', () => {
    const md = '```calc\ninput open = 0 in 0..1\n```\n\n:::::when[open]\n::::bars[B]\n::bar[A]{value=1 show=missingName}\n::::\n\n::::pie[P]\n::slice[S]{value=1 show=missingName}\n::slice[T]{value=1}\n::::\n:::::\n';
    const { html, messages } = renderActive(md, { locale: 'en-US' });
    expect(messages.filter(m => m.severity === 'error')).toEqual([]);
    expect(doc(html).querySelectorAll('[data-active-show="missingName"]')).toHaveLength(2);
  });

  it('still reports it when the chart is visible', () => {
    const { messages } = renderActive('::::bars[B]\n::bar[A]{value=1 show=missingName}\n::::\n', { locale: 'en-US' });
    expect(messages.some(m => /missingName/.test(m.message))).toBe(true);
  });
});

describe('vertical fallback without subgrid (#366 review)', () => {
  it('keeps hidden columns hidden inside the @supports fallback', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(new URL('../../runtime/style.css', import.meta.url), 'utf8');
    const fallback = css.slice(css.indexOf('@supports not (grid-template-columns: subgrid) {\n  .active-doc .active-bars-up'));
    const block = fallback.slice(0, fallback.indexOf('\n}\n'));
    expect(block).toMatch(/\.active-chart-item\[hidden\]\s*\{\s*display:\s*none;?\s*\}/);
  });

  it('centers the value above a column in the flex fallback, not at the right edge (#372)', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(new URL('../../runtime/style.css', import.meta.url), 'utf8');
    const fallback = css.slice(css.indexOf('@supports not (grid-template-columns: subgrid) {\n  .active-doc .active-bars-up'));
    const block = fallback.slice(0, fallback.indexOf('\n}\n'));
    // The subgrid rule's align-self: end would push it right in the column flex box.
    expect(block).toMatch(/\.active-chart-share\s*\{[^}]*align-self:\s*(auto|center|stretch)/);
  });
});

describe('all-hidden charts and huge totals (#372)', () => {
  const calc = '```calc\ninput on = 0 in 0..1\n```\n\n';
  const status = (fig: Element) => fig.querySelector(':scope > .active-chart-status');

  it('gives a pie whose slices are all hidden a neutral status, not "every slice is 0"', () => {
    expect(pieTexts(pieState([v(1), v(2)], [false, false]), 2, 'percent', 0, { kind: 'auto' }, undefined, [false, false]).status).toBe('Nothing to show.');
    expect(pieTexts(pieState([v(0), v(2)], [true, false]), 2, 'percent', 0, { kind: 'auto' }, undefined, [true, false]).status).toBe('Nothing to show: every slice is 0.');
    const fig = doc(renderActive(calc + ':::pie[P]\n::slice[A]{value=1 show=on}\n::slice[B]{value=2 show=on}\n:::\n').html).querySelector('figure')!;
    expect(status(fig)!.textContent).toBe('Nothing to show.');
    expect(status(fig)!.hasAttribute('hidden')).toBe(false);
  });

  it('hides the list of plain bars that are all hidden, and says so', () => {
    const fig = doc(renderActive(calc + ':::bars[B]\n::bar[A]{value=1 show=on}\n::bar[C]{value=2 show=on}\n:::\n').html).querySelector('figure')!;
    expect(fig.querySelector('ul')!.hasAttribute('hidden')).toBe(true);
    expect(status(fig)!.textContent).toBe('Nothing to show.');
    expect(status(fig)!.hasAttribute('hidden')).toBe(false);
    // With one bar shown the status is there, hidden and empty, for the runtime.
    const one = doc(renderActive(calc + ':::bars[B]\n::bar[A]{value=1 show=on}\n::bar[C]{value=2}\n:::\n').html).querySelector('figure')!;
    expect(one.querySelector('ul')!.hasAttribute('hidden')).toBe(false);
    expect(status(one)!.outerHTML).toBe('<p class="active-chart-status" hidden=""></p>');
  });

  it('adds no status to bars without show=', () => {
    const { html } = renderActive(':::bars[B]\n::bar[A]{value=1}\n:::\n\n:::bars[S]\n::bar[A]\n::segment[X]{value=1}\n:::\n');
    expect(doc(html).querySelector('.active-chart-status')).toBeNull();
  });

  it('hides a stacked bar whose segments are all hidden, and the chart when every bar is', () => {
    const md = calc + ':::bars[S]\n::bar[A]\n::segment[X]{value=1 show=on}\n::segment[Y]{value=2 show=on}\n::bar[B]\n::segment[X]{value=3}\n::segment[Y]{value=4 show=on}\n:::\n';
    const fig = doc(renderActive(md, { locale: 'en-US' }).html).querySelector('figure')!;
    const rows = [...fig.querySelectorAll<HTMLElement>('.active-bars-list > li')];
    expect(rows.map(li => li.hasAttribute('hidden'))).toEqual([true, false]);
    expect(rows[1]!.textContent).toBe('B: X 3; total 3');
    expect(status(fig)!.hasAttribute('hidden')).toBe(true);
    const none = doc(renderActive(md.replace('::segment[X]{value=3}', '::segment[X]{value=3 show=on}')).html).querySelector('figure')!;
    expect([...none.querySelectorAll('.active-bars-list > li')].every(li => li.hasAttribute('hidden'))).toBe(true);
    expect(none.querySelector('.active-bars-list')!.hasAttribute('hidden')).toBe(true);
    expect(status(none)!.textContent).toBe('Nothing to show.');
    expect(none.querySelector('svg')).toBeNull();
  });

  it('leaves out a total too large for a number, with its "; total"', () => {
    const state = stackState([[v(1e308), v(1e308)]], [[true, true]], 'sum');
    expect(stackTexts(state, [[true, true]], ['X', 'Y'], 'sum', { kind: 'auto' }, 'en-US').totals).toEqual(['']);
    const fig = doc(renderActive(':::bars[S]\n::bar[A]\n::segment[X]{value=1e308}\n::segment[Y]{value=1e308}\n::bar[B]\n::segment[X]{value=1}\n::segment[Y]{value=1}\n:::\n', { locale: 'en-US' }).html).querySelector('figure')!;
    const [huge, small] = [...fig.querySelectorAll<HTMLElement>('.active-bars-list > li')];
    // The text a screen reader gets: every text node outside a [hidden] element.
    const visibleText = (li: HTMLElement): string => [...li.childNodes].map(n => (n.nodeType === 3 ? n.textContent : (n as HTMLElement).hasAttribute?.('hidden') ? '' : visibleText(n as HTMLElement))).join('');
    expect(visibleText(huge!)).not.toMatch(/∞|total/);
    expect(huge!.querySelectorAll('rect')).toHaveLength(2);
    expect(visibleText(small!)).toBe('B: X 1, Y 1; total 2');
    expect(small!.querySelector('[hidden]')).toBeNull();
  });
});

describe('scrollers (#372)', () => {
  it('leaves tabindex to the runtime: the server markup has none', () => {
    const { html } = renderActive(':::bars[V]{direction=up}\n::bar[A]{value=1}\n:::\n\n:::flow[F]\n::node[A]{id=a}\n:::\n');
    expect(html).not.toMatch(/tabindex/i);
  });
});

describe('a failing bar-level show= (#374 review)', () => {
  it('keeps the bar and its warning when all its segments are hidden', () => {
    const md = '```calc\ninput on = 0 in 0..1\n```\n\n:::bars[S]\n::bar[A]{show=on}\n::segment[X]{value=1}\n::bar[B]{show="1/0"}\n::segment[X]{value=2 show=on}\n:::\n';
    const d = doc(renderActive(md, { locale: 'en-US' }).html);
    const items = [...d.querySelectorAll<HTMLElement>('.active-bars-list > li')];
    expect(items.map(li => li.hasAttribute('hidden'))).toEqual([true, false]);
    expect(items[1]!.textContent).toContain('⚠ show:');
    expect(d.querySelector('.active-bars-list')!.hasAttribute('hidden')).toBe(false);
    expect(d.querySelector('.active-chart-status')?.hasAttribute('hidden')).toBe(true);
  });
});
