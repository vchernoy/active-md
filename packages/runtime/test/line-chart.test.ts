// @vitest-environment jsdom
import { renderActive } from '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import { mount } from '../src/index.js';

/** Generated line charts (#365, part 2) in the browser: live rows, series and scale, and the same HTML as the server. */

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
  return { host, set };
}

function server(md: string): HTMLElement {
  const el = document.createElement('div');
  el.innerHTML = renderActive(md, { locale: 'en-US' }).html;
  return el;
}

type Inputs = { years: number; rate: number; fee: number; bad: number };
const calc = (d: Inputs = { years: 3, rate: 5, fee: 1, bad: 9 }) => `\`\`\`calc
input years = ${d.years} in 0..40
input rate = ${d.rate} in -100..100
input fee = ${d.fee} in 0..5
input bad = ${d.bad} in 0..100
fn step(r) r with { year: r.year + 1, gross: r.gross * (1 + rate / 100) + 100, net: r.net * (1 + (rate - fee) / 100) + 100 }
y0 = { year: 0, gross: 1000, net: 1000 }
\`\`\`

:edit{input=years}
:edit{input=rate}
:edit{input=fee}
:edit{input=bad}

`;

const LINE = `:::line[Balance]{from=y0 next="step(row)" until="row.year >= years" limit=41 x="row.year / 2" xlabel=Year xformat=fixed:1 format=int}
::series[Gross]{value=row.gross color=3 show="fee > 0"}
::series[Net]{value="row.net / (row.year - bad)" color=1}
:::
`;

const EVERY = `:::line[Every 5]{from=y0 next="step(row)" until="row.year >= years" limit=41 every=5 min=0 max=5000}
::series[Net]{value=row.net}
:::
`;

const parts = (root: HTMLElement) => [...root.querySelectorAll('figure.active-line')].map(el => el.outerHTML.replace(/ xmlns="[^"]*"/g, ''));
const rows = (host: HTMLElement) => [...host.querySelectorAll('figure.active-line:first-of-type tbody tr')].map(tr => [...tr.children].map(c => c.textContent));

it('adds and removes rows, x labels and points as until changes', () => {
  const { host, set } = setup(calc() + LINE);
  expect(rows(host).map(r => r[0])).toEqual(['0.0', '0.5', '1.0', '1.5']);
  expect(host.querySelectorAll('.active-line-x > span')).toHaveLength(4);
  set('years', '20');
  expect(rows(host)).toHaveLength(21);
  expect(host.querySelectorAll('.active-line-x > span')).toHaveLength(21);
  expect([...host.querySelectorAll('.active-line-x > span > span')].map(s => s.textContent)).toEqual(['0.0', '2.0', '4.0', '6.0', '8.0', '10.0']);
  expect(host.querySelector('path')!.getAttribute('d')!.match(/[ML]/g)).toHaveLength(21);
  set('years', '0');
  expect(rows(host)).toHaveLength(1);
  // One row: a dot, not an empty path.
  expect(host.querySelector('path')!.getAttribute('d')).toMatch(/^M0\.5 [\d.]+L0\.5 [\d.]+$/);
});

it('hides and shows a series live, and rescales without it', () => {
  const two = LINE.replace('value="row.net / (row.year - bad)"', 'value=row.net');
  const { host, set } = setup(calc({ years: 20, rate: 10, fee: 5, bad: 99 }) + two);
  const top = () => host.querySelector('.active-line-y > span')!.textContent;
  const key = () => [...host.querySelectorAll<HTMLElement>('.active-line-key li')].map(li => li.hidden);
  expect(key()).toEqual([false, false]);
  expect(host.querySelectorAll('svg path')).toHaveLength(2);
  const withGross = top();
  set('fee', '0');
  expect(key()).toEqual([true, false]);
  expect([...host.querySelectorAll<HTMLElement>('thead th')].map(th => th.hidden)).toEqual([false, true, false]);
  expect(host.querySelectorAll('svg path')).toHaveLength(1);
  expect(host.querySelector('svg path')!.getAttribute('class')).toBe('active-line-path active-chart-c1');
  // With fee 0, net grows at the full rate, like gross did: the axis keeps its top. With a smaller rate it shrinks.
  expect(top()).toBe(withGross);
  set('rate', '1');
  expect(Number(top()!.replace(/,/g, ''))).toBeLessThan(Number(withGross!.replace(/,/g, '')));
});

it('breaks the line where a value fails and mends it when the input changes', () => {
  const { host, set } = setup(calc({ years: 6, rate: 5, fee: 1, bad: 3 }) + LINE);
  const status = host.querySelector<HTMLElement>('figure.active-line > .active-chart-status')!;
  const net = () => host.querySelectorAll('svg path')[1]!.getAttribute('d')!;
  expect(status.textContent).toBe('⚠ Net, row 4: division by zero');
  expect(net().match(/M/g)).toHaveLength(2);
  expect(host.querySelector('tbody td.active-error')!.textContent).toBe('⚠ division by zero');
  set('bad', '30');
  expect(status.hidden).toBe(true);
  expect(net().match(/M/g)).toHaveLength(1);
  expect(host.querySelector('tbody td.active-error')).toBeNull();
});

it('keeps true spacing with every, and clamps to a fixed scale', () => {
  const { host, set } = setup(calc({ years: 12, rate: 5, fee: 1, bad: 99 }) + EVERY);
  expect([...host.querySelectorAll('tbody th')].map(th => th.textContent)).toEqual(['0', '5', '10', '12']);
  expect([...host.querySelectorAll('.active-line-y > span')].map(s => s.textContent)).toEqual(['5,000', '3,750', '2,500', '1,250', '0']);
  const xs = () => host.querySelector('path')!.getAttribute('d')!.split(/[ML]/).filter(Boolean).map(p => Number(p.split(' ')[0]));
  expect(xs()).toEqual([0.0385, 0.4231, 0.8077, 0.9615]);
  set('years', '40');
  // Balances above max=5000 sit on the top edge.
  expect(host.querySelector('path')!.getAttribute('d')!.endsWith(' 0')).toBe(true);
});

it('rebuilds exactly the chart the server renders for the same inputs', () => {
  const md = (d: Inputs) => calc(d) + LINE + EVERY;
  const { host, set } = setup(md({ years: 3, rate: 5, fee: 1, bad: 9 }));
  const before = parts(host);
  set('years', '17'); set('rate', '-20'); set('bad', '4');
  expect(parts(host)).toEqual(parts(server(md({ years: 17, rate: -20, fee: 1, bad: 4 }))));
  set('fee', '0');
  expect(parts(host)).toEqual(parts(server(md({ years: 17, rate: -20, fee: 0, bad: 4 }))));
  set('years', '40'); set('rate', '30');
  expect(parts(host)).toEqual(parts(server(md({ years: 40, rate: 30, fee: 0, bad: 4 }))));
  set('years', '3'); set('rate', '5'); set('fee', '1'); set('bad', '9');
  expect(parts(host)).toEqual(before);
});

it('labels fixed ends the format cannot tell apart the same way as the server (#391)', () => {
  const ENDS = `:::line[Ends]{from=y0 next="step(row)" until="row.year >= years" limit=41 min=9950 max=10050 format=compact}
::series[Net]{value=row.net}
:::
`;
  const md = (d: Inputs) => calc(d) + ENDS;
  const { host, set } = setup(md({ years: 3, rate: 5, fee: 1, bad: 9 }));
  expect([...host.querySelectorAll('.active-line-y > span')].map(s => s.textContent)).toEqual(['10.1K', '9.95K']);
  set('years', '7');
  expect(parts(host)).toEqual(parts(server(md({ years: 7, rate: 5, fee: 1, bad: 9 }))));
  expect([...host.querySelectorAll('.active-line-y > span')].map(s => s.textContent)).toEqual(['10.1K', '9.95K']);
});

it('fills a line chart inside a hidden when once it is shown', () => {
  const md = calc({ years: 3, rate: 5, fee: 1, bad: 9 }) + '::::when[years > 5]\n' + LINE + '::::\n';
  const { host, set } = setup(md);
  set('years', '8');
  expect(rows(host)).toHaveLength(9);
  expect(host.querySelectorAll('svg path')).toHaveLength(2);
});
