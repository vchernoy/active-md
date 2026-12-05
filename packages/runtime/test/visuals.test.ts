// @vitest-environment jsdom
import { renderActive } from '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import { mount } from '../src/index.js';

function setup(md: string) {
  const host = document.createElement('div');
  host.innerHTML = renderActive(calc + md, { locale: 'en-US' }).html;
  document.body.append(host);
  const m = mount(host, { locale: 'en-US' });
  const set = (name: string, value: string) => {
    const el = host.querySelector<HTMLInputElement>(`input[data-active-input="${name}"]`)!;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const text = (sel: string) => [...host.querySelectorAll(sel)].map(s => s.textContent);
  return { host, m, set, text };
}

const calc = '```calc\ninput x = 0.4 in -10..10\ninput a = 3 in -100..100\ninput b = 4 in 0..100\n```\n\n:edit{input=x} :edit{input=a} :edit{input=b}\n\n';

it('moves number line points and ranges, and shows errors', () => {
  const { host, set, text } = setup(':::numberline[N]{min=0 max=1}\n::point[X]{value=x}\n::range[Span]{from=0 to="x * 2"}\n::point[Inv]{value="1/x"}\n:::\n');
  expect(text('.active-chart-share')).toEqual(['0.4', '0 to 0.8', '2.5']);
  expect(host.querySelector('circle')!.getAttribute('cx')).toBe('41');
  expect(host.querySelectorAll('circle.active-numberline-outside')).toHaveLength(1);
  set('x', '0.5');
  expect(host.querySelector('circle')!.getAttribute('cx')).toBe('50');
  expect(host.querySelector('rect')!.getAttribute('width')).toBe('90');
  expect(host.querySelectorAll('.active-numberline-outside')).toHaveLength(1);
  set('x', '0');
  expect(text('.active-chart-share')).toEqual(['', '', '⚠ division by zero']);
  expect(host.querySelector('svg')).toBeNull();
  set('x', '0.25');
  expect(text('.active-chart-share')).toEqual(['0.25', '0 to 0.5', '4']);
  expect(host.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
});

it('updates a meter value and its text', () => {
  const { host, set, text } = setup('::meter[M]{value=x format=percent}');
  expect(host.querySelector('meter')!.value).toBe(0.4);
  set('x', '0.9');
  expect(host.querySelector('meter')!.value).toBe(0.9);
  expect(text('.active-meter-value')).toEqual(['90%']);
});

it('fills grid cells and clamps the count', () => {
  const { host, set, text } = setup('::grid[G]{total=10 filled="x * 10"}');
  expect(host.querySelectorAll('.active-grid-on')).toHaveLength(4);
  set('x', '7');
  expect(host.querySelectorAll('.active-grid-on')).toHaveLength(10);
  expect(text('.active-grid-text')).toEqual(['10 of 10']);
  set('x', '-1');
  expect(host.querySelectorAll('.active-grid-on')).toHaveLength(0);
  expect(text('.active-grid-text')).toEqual(['0 of 10']);
});

it('switches the tone of a value', () => {
  const { host, set } = setup(':value[x]{good="x < 0.5" bad="x > 2"}');
  const out = host.querySelector('output')!;
  expect(out.className).toBe('active-value active-tone-good');
  set('x', '1');
  expect(out.className).toBe('active-value');
  set('x', '3');
  expect(out.className).toBe('active-value active-tone-bad');
});

it('gives no tone while a condition fails', () => {
  const { host, set } = setup(':value[x]{good="1/a > 0" bad="x > 2"}');
  const out = host.querySelector('output')!;
  expect(out.className).toBe('active-value active-tone-good');
  set('a', '0');
  expect(out.className).toBe('active-value');
  set('a', '1');
  expect(out.className).toBe('active-value active-tone-good');
});

it('redraws shapes and shows a problem instead of the drawing', () => {
  const { host, set, text } = setup('::triangle[T]{a=a b=b}');
  expect(text('.active-shape-text')).toEqual(['a = 3, b = 4, c = 5, angle 90°']);
  set('a', '6');
  set('b', '8');
  expect(text('.active-shape-text')).toEqual(['a = 6, b = 8, c = 10, angle 90°']);
  expect(host.querySelectorAll('svg text')).toHaveLength(3);
  set('a', '-1');
  expect(text('.active-shape-text')).toEqual(['⚠ a must be greater than 0 (got -1)']);
  expect(host.querySelector('svg')).toBeNull();
  expect(host.querySelector('.active-shape-text')!.classList.contains('active-error')).toBe(true);
});
