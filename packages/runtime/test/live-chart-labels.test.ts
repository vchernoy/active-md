// @vitest-environment jsdom
import { renderActive } from '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import { mount } from '../src/index.js';

/**
 * Live values in chart titles and labels (#240) in the browser: :value and non-constant {{…}} update with their
 * inputs, the text alternatives follow, and the page stays the same HTML as a fresh server render.
 */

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

const calc = (n = 3, d = 2) => `\`\`\`calc
input n = ${n} in 0..100
input d = ${d} in 0..10
y0 = { year: 0, balance: 100 }
\`\`\`

:edit{input=n}
:edit{input=d}

`;

// A written chart's runtime redraws from its expressions and leaves the server's drawing values as they were.
const figures = (root: HTMLElement) => [...root.querySelectorAll('figure')].map(el => el.outerHTML.replace(/ xmlns="[^"]*"/g, '').replace(/ data-active-(pie-shares|bar-values)="[^"]*"/g, ''));
const text = (root: HTMLElement, selector: string) => [...root.querySelectorAll(selector)].map(el => el.textContent);

const PIE = ':::pie[Pie for :value[n] years]\n::slice[Stocks {{n * 10 | int}}%]{value=n}\n::slice[Bonds]{value=10}\n:::\n';
const BARS = ':::bars[Costs over {{n}} years]\n::bar[Rent :value[n * 12]{format=int}]{value=n}\n::bar[Food]{value=4}\n:::\n';
const STACKED = ':::bars[Money]\n::bar[Now]\n::segment[Saved {{n}}]{value=n}\n::segment[Growth]{value=5}\n::bar[Later]\n::segment[Saved {{n}}]{value=2}\n::segment[Growth]{value=1}\n:::\n';
const LINE = ':::line[Balance after :value[n] years]{from=y0 next="row with { year: row.year + 1, balance: row.balance * 2 }" until="row.year >= 2" limit=5}\n::series[Balance at {{n}}]{value="row.balance / (n - 7)"}\n:::\n';
const GENERATED = ':::bars[Years to {{n}}]{from=y0 next="row with { year: row.year + 1 }" until="row.year >= 1" limit=5}\n::bar[Year {{row.year}}]{value=row.balance}\n:::\n';

it('updates a pie title and slice label, the graphic name and the legend', () => {
  const { host, set } = setup(calc() + PIE);
  expect(text(host, 'figcaption')).toEqual(['Pie for 3 years']);
  expect(host.querySelector('.active-pie-graphic')!.getAttribute('aria-label')).toBe('Pie chart: Pie for 3 years');
  expect(text(host, '.active-chart-legend .active-chart-label')).toEqual(['Stocks 30%', 'Bonds']);
  set('n', '7');
  expect(text(host, 'figcaption')).toEqual(['Pie for 7 years']);
  expect(host.querySelector('.active-pie-graphic')!.getAttribute('aria-label')).toBe('Pie chart: Pie for 7 years');
  expect(text(host, '.active-chart-legend .active-chart-label')).toEqual(['Stocks 70%', 'Bonds']);
  expect(figures(host)).toEqual(figures(server(calc(7) + PIE)));
});

it('updates a bar chart title and bar label, the list name and its text', () => {
  const { host, set } = setup(calc() + BARS);
  expect(host.querySelector('.active-bars-list')!.getAttribute('aria-label')).toBe('Bar chart: Costs over 3 years');
  expect(text(host, '.active-bars-list > li')).toEqual(['Rent 363', 'Food4']);
  set('n', '5');
  expect(host.querySelector('.active-bars-list')!.getAttribute('aria-label')).toBe('Bar chart: Costs over 5 years');
  expect(text(host, '.active-bars-list > li')).toEqual(['Rent 605', 'Food4']);
  expect(figures(host)).toEqual(figures(server(calc(5) + BARS)));
});

it('updates a stacked segment label in the legend and in every bar\'s text', () => {
  const { host, set } = setup(calc() + STACKED);
  expect(text(host, '.active-bars-list > li')).toEqual(['Now: Saved 3 3, Growth 5; total 8', 'Later: Saved 3 2, Growth 1; total 3']);
  expect(text(host, '.active-bars-key .active-chart-label')).toEqual(['Saved 3', 'Growth']);
  // Only the label's input changes: the bars' values are the same, their text is not.
  set('d', '4');
  set('n', '6');
  expect(text(host, '.active-bars-list > li')).toEqual(['Now: Saved 6 6, Growth 5; total 11', 'Later: Saved 6 2, Growth 1; total 3']);
  expect(text(host, '.active-bars-key .active-chart-label')).toEqual(['Saved 6', 'Growth']);
  expect(figures(host)).toEqual(figures(server(calc(6, 4) + STACKED)));
});

it('updates a line chart title and series label in the legend, the table caption and headers', () => {
  const { host, set } = setup(calc() + LINE);
  expect(text(host, 'figcaption, caption')).toEqual(['Balance after 3 years', 'Balance after 3 years']);
  expect(text(host, 'thead th')).toEqual(['Row', 'Balance at 3']);
  expect(text(host, '.active-line-key .active-chart-label')).toEqual(['Balance at 3']);
  set('n', '9');
  expect(text(host, 'figcaption, caption')).toEqual(['Balance after 9 years', 'Balance after 9 years']);
  expect(text(host, 'thead th')).toEqual(['Row', 'Balance at 9']);
  expect(text(host, '.active-line-key .active-chart-label')).toEqual(['Balance at 9']);
  expect(figures(host)).toEqual(figures(server(calc(9) + LINE)));
  // n = 7 divides by zero: the status names the series by its current label, as the server does.
  set('n', '7');
  expect(host.querySelector('.active-chart-status')!.textContent).toContain('Balance at 7');
  expect(figures(host)).toEqual(figures(server(calc(7) + LINE)));
});

it('updates the title of a generated bar chart and its list name', () => {
  const { host, set } = setup(calc() + GENERATED);
  set('n', '8');
  expect(host.querySelector('.active-bars-list')!.getAttribute('aria-label')).toBe('Bar chart: Years to 8');
  expect(figures(host)).toEqual(figures(server(calc(8) + GENERATED)));
});

it('shows ⚠ in a label whose value fails, and recovers', () => {
  const md = ':::pie[Share :value[10 / (n - 4)]]\n::slice[A]{value=1}\n:::\n';
  const { host, set } = setup(calc() + md);
  set('n', '4');
  const value = host.querySelector('figcaption .active-value')!;
  expect(value.textContent).toBe('⚠ division by zero');
  expect(value.classList.contains('active-error')).toBe(true);
  expect(figures(host)).toEqual(figures(server(calc(4) + md)));
  set('n', '9');
  expect(host.querySelector('figcaption')!.textContent).toBe('Share 2');
  expect(figures(host)).toEqual(figures(server(calc(9) + md)));
});

it('fills in live labels when a hidden chart is revealed', () => {
  const md = `:::when[d > 3]\n${PIE}${BARS}:::\n`;
  const { host, set } = setup(calc() + md);
  set('n', '6');
  set('d', '5');
  expect(text(host, 'figcaption')).toEqual(['Pie for 6 years', 'Costs over 6 years']);
  expect(figures(host)).toEqual(figures(server(calc(6, 5) + md)));
});

// The label's block has a text with a |, which is not the one before the format (#866).
const block = (value: string) => `{ s = "a|b"; if s == "a|b" then ${value} else 0 }`;
it.each([
  ['a written bar', `:::bars[T]\n::bar[A {{ ${block('n')} | fixed:2 }}]{value=n}\n:::\n`, '.active-chart-label', ['A 3.00'], ['A 5.00']],
  ['a generated bar', `:::bars[T]{from=y0 next="row with { year: row.year + 1 }" until="row.year >= 1" limit=5}\n::bar[A {{ ${block('row.year + n')} | fixed:2 }}]{value=row.balance}\n:::\n`, '.active-chart-label', ['A 3.00', 'A 4.00'], ['A 5.00', 'A 6.00']],
  ['a slice and the title of a pie', `:::pie[T {{ ${block('n')} | fixed:1 }}]\n::slice[A {{ ${block('n')} | fixed:2 }}]{value=n}\n:::\n`, 'figcaption, .active-chart-label', ['T 3.0', 'A 3.00'], ['T 5.0', 'A 5.00']],
  ['a node and an edge of a flow', `:::flow[T]\n::node[A {{ ${block('n')} | fixed:2 }}]{id=a}\n::node[B]{id=b}\n::edge[e {{ ${block('n')} }}]{from=a to=b}\n:::\n`, '.active-flow-node, .active-flow-label', ['A 3.00', 'B', 'e 3'], ['A 5.00', 'B', 'e 5']],
])('keeps the format of %s when an input changes, if the expression has a | in a text', (_name, md, selector, before, after) => {
  const { host, set } = setup(calc() + md);
  expect(text(host, selector)).toEqual(before);
  set('n', '5');
  expect(text(host, selector)).toEqual(after);
  expect(figures(host)).toEqual(figures(server(calc(5) + md)));
});
