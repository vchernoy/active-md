// @vitest-environment jsdom
import { renderActive } from '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import { mount } from '../src/index.js';

function setup(md: string) {
  const host = document.createElement('div');
  host.innerHTML = renderActive(md, { locale: 'en-US' }).html;
  document.body.append(host);
  mount(host, { locale: 'en-US' });
  const set = (name: string, value: string) => {
    const el = host.querySelector<HTMLInputElement>(`input[data-active-input="${name}"]`)!;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const rows = () => [...host.querySelectorAll<HTMLElement>('.active-bars-list > li')];
  const texts = () => rows().filter(li => !li.hidden).map(li => li.textContent);
  const rects = () => rows().map(li => [...li.querySelectorAll('rect')].map(r => `${r.getAttribute('class')!.replace('active-chart-bar ', '').replace('active-chart-segment ', '')}:${r.getAttribute('x')}+${r.getAttribute('width')}`));
  return { host, set, rows, texts, rects };
}

const calc = '```calc\ninput a = 70 in -200..200\ninput fee = 1 in 0..1\ninput on = 1 in 0..1\n```\n\n:edit{input=a}\n:edit{input=fee}\n:edit{input=on}\n\n';
const STACKED = ':::bars[Money]{format=int}\n::bar[10 years]\n::segment[Contributed]{value=a color=1}\n::segment[Growth]{value=45 color=2}\n::segment[Lost to fees]{value=12 color=6 show="fee > 0"}\n::bar[20 years]{show=on}\n::segment[Contributed]{value=140}\n::segment[Growth]{value=120}\n::segment[Lost to fees]{value=30 show="fee > 0"}\n:::\n';

it('updates segments, totals and the text alternative live', () => {
  const { set, texts, rects } = setup(calc + STACKED);
  expect(texts()).toEqual(['10 years: Contributed 70, Growth 45, Lost to fees 12; total 127', '20 years: Contributed 140, Growth 120, Lost to fees 30; total 290']);
  set('a', '160');
  expect(texts()[0]).toBe('10 years: Contributed 160, Growth 45, Lost to fees 12; total 217');
  // The scale follows the tallest stack, now 290 still.
  expect(rects()[0]).toEqual(['active-chart-c1:0+0.5517', 'active-chart-c2:0.5517+0.1552', 'active-chart-c6:0.7069+0.0414']);
});

it('toggles a segment with show=: drawing, legend and text', () => {
  const { host, set, texts, rects } = setup(calc + STACKED);
  const key = () => [...host.querySelectorAll<HTMLElement>('.active-bars-key li')].map(li => li.hidden);
  set('fee', '0');
  expect(texts()).toEqual(['10 years: Contributed 70, Growth 45; total 115', '20 years: Contributed 140, Growth 120; total 260']);
  expect(rects().map(r => r.length)).toEqual([2, 2]);
  expect(key()).toEqual([false, false, true]);
  set('fee', '1');
  expect(rects().map(r => r.length)).toEqual([3, 3]);
  expect(key()).toEqual([false, false, false]);
});

it('toggles a whole stacked bar and rescales the rest', () => {
  const { set, rows, rects } = setup(calc + STACKED);
  set('on', '0');
  expect(rows().map(li => li.hidden)).toEqual([false, true]);
  expect(rects()[1]).toEqual([]);
  expect(rects()[0]!.at(-1)).toBe('active-chart-c6:0.9055+0.0945');
  set('on', '1');
  expect(rows().map(li => li.hidden)).toEqual([false, false]);
  expect(rects()[1]).toHaveLength(3);
});

it('stacks a negative segment below zero, and redraws what the server drew', () => {
  const md = calc + STACKED;
  const server = document.createElement('div');
  server.innerHTML = renderActive(md.replace('a = 70', 'a = -50'), { locale: 'en-US' }).html;
  const { host, set, rects } = setup(md);
  set('a', '-50');
  expect(rects()[0]![0]).toMatch(/^active-chart-c1:0\+0\.147/);
  expect(host.querySelectorAll('line.active-bar-zero')).toHaveLength(2);
  const svg = (root: Element) => [...root.querySelectorAll('.active-bar-track')].map(t => t.innerHTML.replace(/ xmlns="[^"]*"/g, ''));
  expect(svg(host)).toEqual(svg(server));
  expect(host.querySelector('.active-chart-share')!.textContent).toBe('7');
});

it('shows a percent error at the bar until it is fixed', () => {
  const md = calc + ':::bars[P]{stack=percent}\n::bar[A]\n::segment[X]{value=a}\n::segment[Y]{value=10}\n:::\n';
  const { host, set, rects } = setup(md);
  expect(rects()[0]).toEqual(['active-chart-c1:0+0.875', 'active-chart-c2:0.875+0.125']);
  set('a', '-1');
  const share = host.querySelector('.active-chart-share')!;
  expect(share.textContent).toBe('⚠ X: stack=percent needs values of 0 or more (got -1)');
  expect(share.classList.contains('active-error')).toBe(true);
  expect(host.querySelector('rect')).toBeNull();
  set('a', '30');
  expect(rects()[0]).toEqual(['active-chart-c1:0+0.75', 'active-chart-c2:0.75+0.25']);
  expect(host.querySelector('.active-error')).toBeNull();
});

it('toggles plain bars with show=, and draws vertical columns', () => {
  const md = calc + ':::bars[V]{direction=up}\n::bar[A]{value=a}\n::bar[B]{value=140 show=on}\n:::\n';
  const { host, set, rows } = setup(md);
  const heights = () => rows().map(li => li.querySelector('rect')?.getAttribute('height') ?? null);
  expect(heights()).toEqual(['0.5', '1']);
  set('on', '0');
  expect(rows().map(li => li.hidden)).toEqual([false, true]);
  expect(heights()).toEqual(['1', null]);
  expect(rows()[1]!.querySelector('.active-chart-share')!.textContent).toBe('');
  set('a', '-70');
  expect(host.querySelector('rect')!.getAttribute('y')).toBe('0');
  expect(host.querySelector('line')!.getAttribute('y1')).toBe('0');
});

it('keeps an item shown when its show= fails, and says so', () => {
  const md = calc + ':::bars[S]\n::bar[A]{value=10 show="1 / a"}\n:::\n\n:::bars[T]\n::bar[A]\n::segment[X]{value=1 show="1 / a"}\n:::\n\n:::pie[P]\n::slice[S]{value=1 show="1 / a"}\n::slice[T]{value=1}\n:::\n';
  const { host, set } = setup(md);
  set('a', '0');
  const errors = [...host.querySelectorAll('.active-error')].map(e => e.textContent);
  expect(errors).toEqual(['⚠ show: division by zero', '⚠ X: show: division by zero', '⚠ show: division by zero']);
  expect(host.querySelectorAll('li[hidden]')).toHaveLength(0);
  expect(host.querySelectorAll('.active-bars rect')).toHaveLength(2);
  set('a', '5');
  expect(host.querySelector('.active-error')).toBeNull();
});

it('toggles pie slices with show=', () => {
  const md = calc + ':::pie[P]{labels=both}\n::slice[A]{value=1}\n::slice[B]{value=3 show=on}\n:::\n';
  const { host, set } = setup(md);
  const legend = () => [...host.querySelectorAll<HTMLElement>('.active-pie li')].map(li => [li.hidden, li.querySelector('.active-chart-share')!.textContent]);
  expect(legend()).toEqual([[false, '1 (25%)'], [false, '3 (75%)']]);
  set('on', '0');
  expect(legend()).toEqual([[false, '1 (100%)'], [true, '']]);
  expect(host.querySelector('.active-pie circle')).not.toBeNull();
  set('on', '1');
  expect(host.querySelectorAll('.active-pie path')).toHaveLength(2);
});

it('reports an invalid show= from a hidden when branch once it is revealed (#366 review)', () => {
  const md = '```calc\ninput open = 0 in 0..1\n```\n\n:edit{input=open}\n\n:::::when[open]\n::::bars[Plain]\n::bar[A]{value=1 show=missingName}\n::bar[B]{value=2}\n::::\n\n::::bars[Stacked]\n::bar[X]\n::segment[P]{value=1 show=missingName}\n::segment[Q]{value=2}\n::::\n\n::::pie[Pie]\n::slice[S]{value=1 show=missingName}\n::slice[T]{value=1}\n::::\n:::::\n';
  const { host, set } = setup(md);
  // The server kept each expression, so the runtime can report it.
  expect(host.querySelectorAll('[data-active-show="missingName"]')).toHaveLength(3);
  set('open', '1');
  const plain = host.querySelectorAll<HTMLElement>('.active-bars-list')[0]!.querySelectorAll<HTMLElement>(':scope > li');
  expect(plain[0]!.hidden).toBe(false);
  expect(plain[0]!.textContent).toContain('⚠ show:');
  const stackedBar = host.querySelectorAll<HTMLElement>('.active-bars-list')[1]!.querySelector<HTMLElement>(':scope > li')!;
  expect(stackedBar.hidden).toBe(false);
  expect(stackedBar.textContent).toMatch(/⚠ P: show: unknown/);
  const slice = host.querySelectorAll<HTMLElement>('[data-active-show="missingName"]')[2]!;
  expect(slice.hidden).toBe(false);
  expect(slice.textContent).toContain('⚠ show:');
});
