// @vitest-environment jsdom
import { renderActive } from '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import { mount } from '../src/index.js';

function setup(md: string) {
  const host = document.createElement('div');
  host.innerHTML = renderActive(md, { locale: 'en-US' }).html;
  document.body.append(host);
  mount(host, { locale: 'en-US' });
  const slide = (name: string, value: string) => {
    const el = host.querySelector<HTMLInputElement>(`input[type="range"][data-active-input="${name}"]`)!;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  return { host, slide };
}

const calc = '```calc\ninput share = 0.25 in 0..1\ninput vti = 60 in 0..100\nvxus = 100 - vti\n```\n\n';

it('updates a formatted slider readout', () => {
  const { host, slide } = setup(calc + ':slider{input=share step=0.05 format=percent:0}');
  slide('share', '0.4');
  expect(host.querySelector('output[data-active-value="share"]')!.textContent).toBe('40%');
});

it('renders no readout with output=none while the author\'s own values update', () => {
  const { host, slide } = setup(calc + ':slider[US share]{input=vti step=5 output=none} US :value[vti]{format=int}%, international :value[vxus]{format=int}%');
  expect(host.querySelectorAll('output')).toHaveLength(2);
  slide('vti', '80');
  expect([...host.querySelectorAll('output')].map(o => o.textContent)).toEqual(['80', '20']);
});

it('updates a legacy :input slider readout with format=, and plain and compact values (#144)', () => {
  // The range stays within 0..100: jsdom clamps a range input's value to 100 when value comes before max.
  const doc = '```calc\ninput n = 15 in 0..100\nbig = n * 100000\nyear = 2000 + n\n```\n\n:input[n]{widget=slider step=0.5 format=fixed:1} :value[year]{format=plain} :value[big]{format=compact}';
  const { host, slide } = setup(doc);
  const readout = host.querySelector('label output[data-active-value="n"]')!;
  expect(readout.textContent).toBe('15.0');
  slide('n', '42.5');
  expect(readout.textContent).toBe('42.5');
  expect(host.querySelector('output[data-active-value="year"]')!.textContent).toBe('2042.5');
  expect(host.querySelector('output[data-active-value="big"]')!.textContent).toBe('4.3M');
  slide('n', '26');
  expect(host.querySelector('output[data-active-value="year"]')!.textContent).toBe('2026');
});
