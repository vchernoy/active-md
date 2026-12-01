// @vitest-environment jsdom
import { renderActive } from '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import { mount } from '../src/index.js';

function setup(md: string) {
  const host = document.createElement('div');
  host.innerHTML = renderActive(md, { locale: 'en-US' }).html;
  document.body.append(host);
  const m = mount(host, { locale: 'en-US' });
  const set = (name: string, value: string) => {
    const el = host.querySelector<HTMLInputElement>(`input[data-active-input="${name}"]`)!;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const shares = () => [...host.querySelectorAll('.active-chart-share')].map(s => s.textContent);
  return { host, m, set, shares };
}

const calc = '```calc\ninput sp = 60 in 0..100\ninput bonds = 30 in 0..100\ninput show = 1 in 0..1\n```\n\n';
const PIE = ':::pie[Portfolio]\n::slice[S&P 500]{value=sp}\n::slice[Bonds]{value=bonds}\n::slice[Cash]{value=\"100 - sp - bonds\"}\n:::\n';

it('updates shares and slices when an input changes', () => {
  const { host, set, shares } = setup(calc + ':edit{input=sp} :edit{input=bonds}\n\n' + PIE);
  expect(shares()).toEqual(['60%', '30%', '10%']);
  const before = host.querySelector('svg path:first-child')!.getAttribute('d');
  set('bonds', '40');
  expect(shares()).toEqual(['60%', '40%', '0%']);
  expect(host.querySelectorAll('svg path')).toHaveLength(2);
  expect(host.querySelector('svg path')!.getAttribute('d')).toBe(before);
  expect(host.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
});

it('shows an error on the offending slice and removes the drawing, then recovers', () => {
  const { host, set, shares } = setup(calc + ':edit{input=sp} :edit{input=bonds}\n\n' + PIE);
  set('sp', '80');
  expect(shares()[2]).toMatch(/^⚠ .*negative/);
  expect(host.querySelector('.active-chart-share.active-error')).not.toBeNull();
  expect(host.querySelector('svg')).toBeNull();
  set('sp', '50');
  expect(shares()).toEqual(['50%', '30%', '20%']);
  expect(host.querySelector('.active-error')).toBeNull();
  expect(host.querySelectorAll('svg path')).toHaveLength(3);
});

it('keeps color= slices on their color after an update', () => {
  const { host, set } = setup(calc + ':edit{input=sp}\n\n:::pie[P]\n::slice[Stocks]{value=sp color=5}\n::slice[Bonds]{value=bonds color=3}\n:::\n');
  set('sp', '10');
  expect([...host.querySelectorAll('svg path')].map(p => p.getAttribute('class'))).toEqual(['active-chart-slice active-chart-c5', 'active-chart-slice active-chart-c3']);
});

it('switches to the empty state when every slice is 0', () => {
  const { host, set } = setup(calc + ':edit{input=sp} :edit{input=bonds}\n\n:::pie[P]\n::slice[A]{value=sp}\n::slice[B]{value=bonds}\n:::\n');
  set('sp', '0');
  set('bonds', '0');
  const status = host.querySelector<HTMLElement>('.active-chart-status')!;
  expect(status.hidden).toBe(false);
  expect(status.textContent).toContain('Nothing to show');
  expect(host.querySelector('svg')).toBeNull();
  set('sp', '5');
  expect(status.hidden).toBe(true);
  expect(host.querySelector('svg circle')).not.toBeNull();
});

it('formats values with labels=value and draws a pie revealed by a condition', () => {
  const { host, set, shares } = setup(calc + ':edit{input=show}\n\n::::when[show]\n:::pie[P]{labels=value format=fixed:1}\n::slice[A]{value=sp}\n::slice[B]{value=bonds}\n:::\n::::\n');
  expect(shares()).toEqual(['60.0', '30.0']);
  set('show', '0');
  set('show', '1');
  expect(host.querySelectorAll('svg path')).toHaveLength(2);
});

it('formats percentages from share= and still reads digits from HTML rendered before 0.16', () => {
  const { host, set, shares } = setup(calc + ':edit{input=sp}\n\n:::pie[P]{share=percent:1}\n::slice[A]{value=sp}\n::slice[B]{value=bonds}\n:::\n');
  set('sp', '10');
  expect(shares()).toEqual(['25.0%', '75.0%']);
  const old = document.createElement('div');
  old.innerHTML = renderActive(calc + ':edit{input=sp}\n\n:::pie[P]{share=percent:2}\n::slice[A]{value=sp}\n::slice[B]{value=bonds}\n:::\n', { locale: 'en-US' }).html
    .replace('data-active-pie-share="percent:2"', 'data-active-pie-digits="2"');
  document.body.append(old);
  mount(old, { locale: 'en-US' });
  const input = old.querySelector<HTMLInputElement>('input[data-active-input="sp"]')!;
  input.value = '10'; input.dispatchEvent(new Event('input', { bubbles: true }));
  expect([...old.querySelectorAll('.active-chart-share')].map(s => s.textContent)).toEqual(['25.00%', '75.00%']);
  void host;
});
