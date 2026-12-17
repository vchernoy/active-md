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
  const values = () => [...host.querySelectorAll('.active-chart-share')].map(s => s.textContent);
  const widths = () => [...host.querySelectorAll('.active-bar-track')].map(t => t.querySelector('rect')?.getAttribute('width') ?? null);
  return { host, m, set, values, widths };
}

const calc = '```calc\ninput rent = 1000 in -5000..5000\ninput food = 500 in 0..5000\ninput on = 1 in 0..1\n```\n\n';
const BARS = ':::bars[Costs]{format=fixed:0}\n::bar[Rent]{value=rent}\n::bar[Food]{value=food color=4}\n::bar[Left]{value="2000 - rent - food"}\n:::\n';

it('updates values and bars when an input changes', () => {
  const { host, set, values, widths } = setup(calc + ':edit{input=rent}\n\n' + BARS);
  expect(values()).toEqual(['1,000', '500', '500']);
  expect(widths()).toEqual(['1', '0.5', '0.5']);
  set('rent', '500');
  expect(values()).toEqual(['500', '500', '1,000']);
  expect(widths()).toEqual(['0.5', '0.5', '1']);
  expect(host.querySelectorAll('rect')[1]!.getAttribute('class')).toBe('active-chart-bar active-chart-c4');
  expect(host.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
});

it('draws a zero line when a value goes negative, and removes it again', () => {
  const { host, set, widths } = setup(calc + ':edit{input=rent}\n\n' + BARS);
  set('rent', '2500');
  expect(host.querySelectorAll('line.active-bar-zero')).toHaveLength(3);
  expect(widths()).toEqual(['0.7143', '0.1429', '0.2857']);
  set('rent', '1000');
  expect(host.querySelector('line')).toBeNull();
});

it('shows an error on the failing bar and removes the bars, then recovers', () => {
  const md = calc + ':edit{input=food}\n\n:::bars[R]\n::bar[Rent]{value=rent}\n::bar[Ratio]{value="rent / food"}\n:::\n';
  const { host, set, values } = setup(md);
  set('food', '0');
  expect(values()[1]).toMatch(/^⚠ /);
  expect(host.querySelector('.active-chart-share.active-error')).not.toBeNull();
  expect(host.querySelector('svg')).toBeNull();
  set('food', '500');
  expect(values()).toEqual(['1,000', '2']);
  expect(host.querySelector('.active-error')).toBeNull();
  expect(host.querySelectorAll('rect')).toHaveLength(2);
});

it('draws bars inside a when once it is shown', () => {
  const md = '```calc\ninput on = 0 in 0..1\n```\n\n:edit{input=on}\n\n::::when[on]\n:::bars[T]{max=10}\n::bar[A]{value=5}\n:::\n::::\n';
  const { host, set, widths } = setup(md);
  expect(host.querySelector('svg')).toBeNull();
  set('on', '1');
  expect(widths()).toEqual(['0.5']);
});

it('keeps labels=none values hidden from sight after an update, but shows an error', () => {
  const md = calc + ':edit{input=food}\n\n:::bars[R]{labels=none}\n::bar[Rent]{value=rent}\n::bar[Ratio]{value="rent / food"}\n:::\n';
  const { host, set, values } = setup(md);
  const hidden = () => [...host.querySelectorAll('.active-chart-share')].map(s => s.classList.contains('active-visually-hidden'));
  set('food', '250');
  expect(values()).toEqual(['1,000', '4']);
  expect(hidden()).toEqual([true, true]);
  set('food', '0');
  expect(hidden()).toEqual([true, false]);
  expect(values()[1]).toMatch(/^⚠ /);
});

it('clamps to max after an update, and redraws the same SVG as the server', () => {
  const md = calc + ':edit{input=rent}\n\n:::bars[Out of 2000]{max=2000}\n::bar[Rent]{value=rent color=6}\n:::\n';
  const server = document.createElement('div');
  server.innerHTML = renderActive(md.replace('rent = 1000', 'rent = 3000'), { locale: 'en-US' }).html;
  const { host, set, widths } = setup(md);
  expect(widths()).toEqual(['0.5']);
  set('rent', '3000');
  expect(widths()).toEqual(['1']);
  expect(host.querySelector('.active-chart-share')!.textContent).toBe('3,000');
  const shape = (root: Element) => { const r = root.querySelector('rect')!; return ['class', 'x', 'y', 'width', 'height'].map(a => r.getAttribute(a)); };
  expect(shape(host)).toEqual(shape(server));
});

it.each([
  { kind: 'plain', generator: '', rows: '::bar[Ratio]{value="rent / food"}', stacked: false },
  { kind: 'stacked', generator: '', rows: '::bar[Ratio]\n::segment[Amount]{value="rent / food"}', stacked: true },
  { kind: 'generated plain', generator: ' from=1 next="row + 1" until="row >= 1" limit=1', rows: '::bar[Ratio]{value="row * rent / food"}', stacked: false },
  { kind: 'generated stacked', generator: ' from=1 next="row + 1" until="row >= 1" limit=1', rows: '::bar[Ratio]\n::segment[Amount]{value="row * rent / food"}', stacked: true },
])('formats visually hidden $kind bar values before and after mounting', ({ generator, rows, stacked }) => {
  const source = calc + ':edit{input=food}\n\n' + `:::bars[R]{labels=none format=fixed:2${generator}}\n${rows}\n:::\n`;
  const rendered = renderActive(source, { locale: 'en-US' });
  expect(rendered.messages).toEqual([]);
  const server = document.createElement('div');
  server.innerHTML = rendered.html;

  const hiddenText = (root: HTMLElement) => {
    const selector = stacked
      ? '.active-bar-parts.active-visually-hidden, .active-chart-share.active-visually-hidden'
      : '.active-chart-share.active-visually-hidden';
    return [...root.querySelectorAll(selector)].map(node => node.textContent);
  };
  expect(hiddenText(server)).toEqual(stacked ? ['Amount 2.00', '2.00'] : ['2.00']);

  const { host, set } = setup(source);
  set('food', '320');
  expect(hiddenText(host)).toEqual(stacked ? ['Amount 3.13', '3.13'] : ['3.13']);
});
