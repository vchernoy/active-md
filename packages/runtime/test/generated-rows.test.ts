// @vitest-environment jsdom
import { renderActive } from '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import { mount } from '../src/index.js';

/** Generated rows (#365) in the browser: live row counts, and the same HTML as the server for the same inputs. */

function setup(md: string) {
  const host = document.createElement('div');
  host.innerHTML = renderActive(md, { locale: 'en-US' }).html;
  document.body.append(host);
  const mounted = mount(host, { locale: 'en-US' });
  const set = (name: string, value: string) => {
    const el = host.querySelector<HTMLInputElement>(`input[data-active-input="${name}"]`)!;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  return { host, set, mounted };
}

/** The server's HTML for the document with other input defaults, parsed like the runtime's page. */
function server(md: string): HTMLElement {
  const el = document.createElement('div');
  el.innerHTML = renderActive(md, { locale: 'en-US' }).html;
  return el;
}

const calc = (defaults = { years: 3, rate: 5, fee: 1, on: 1 }) => `\`\`\`calc
input years = ${defaults.years} in 0..40
input rate = ${defaults.rate} in -100..100
input fee = ${defaults.fee} in 0..5
input on = ${defaults.on} in 0..1
fn step(r) r with { year: r.year + 1, paid: r.paid + 100, balance: r.balance * (1 + rate / 100) + 100 }
y0 = { year: 0, paid: 1000, balance: 1000 }
\`\`\`

:edit{input=years}
:edit{input=rate}
:edit{input=fee}
:edit{input=on}

`;

const TABLE = `:::table[Year by year]{from=y0 next="step(row)" until="row.year >= years" limit=10 format=int}
::col[Year]{value=row.year}
::col[Balance]{value=row.balance}
::col[Per year]{value="row.balance / row.year" format=fixed:1}
:::
`;

const BARS = `:::bars[Balance]{direction=up from=y0 next="step(row)" until="row.year >= years" limit=10 every=2 format=int}
::bar[Year {{row.year}}]{show=on}
::segment[Paid]{value=row.paid color=1}
::segment[Growth]{value="row.balance - row.paid" color=3}
::segment[Fees]{value="fee * row.year" color=6 show="fee > 0"}
:::
`;

const PLAIN = `:::bars[Plain]{from=y0 next="step(row)" until="row.year >= years" limit=10 format=int}
::bar[Y{{row.year | int}}]{value=row.balance color=2}
:::
`;

const cells = (host: HTMLElement) => [...host.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(td => td.textContent));

it('adds and removes table rows as until changes, with error cells and the status line', () => {
  const md = calc() + TABLE;
  const { host, set } = setup(md);
  expect(cells(host)).toEqual([
    ['0', '1,000', '⚠ division by zero'],
    ['1', '1,150', '1,150.0'],
    ['2', '1,308', '653.8'],
    ['3', '1,473', '491.0'],
  ]);
  expect(host.querySelector('tbody td.active-error')).not.toBeNull();
  set('years', '5');
  expect(cells(host)).toHaveLength(6);
  set('years', '0');
  expect(cells(host)).toHaveLength(1);
  const status = host.querySelector<HTMLElement>('.active-table .active-chart-status')!;
  expect(status.hidden).toBe(true);
  // Past the limit: the rows stop at 10 and a note says until was not reached.
  set('years', '20');
  expect(cells(host)).toHaveLength(10);
  expect(status.hidden).toBe(false);
  expect(status.textContent).toBe('Stopped at limit=10 rows; until was not reached.');
  set('years', '3');
  expect(status.hidden).toBe(true);
});

it('rebuilds exactly the rows the server renders for the same inputs', () => {
  const md = calc() + TABLE + BARS + PLAIN;
  const { host, set } = setup(md);
  const parts = (root: HTMLElement) => [...root.querySelectorAll('.active-table, figure.active-bars')].map(el => el.outerHTML.replace(/ xmlns="[^"]*"/g, ''));
  const before = parts(host);
  set('years', '7'); set('rate', '-20'); set('fee', '0');
  expect(parts(host)).toEqual(parts(server(calc({ years: 7, rate: -20, fee: 0, on: 1 }) + TABLE + BARS + PLAIN)));
  set('on', '0');
  expect(parts(host)).toEqual(parts(server(calc({ years: 7, rate: -20, fee: 0, on: 0 }) + TABLE + BARS + PLAIN)));
  set('years', '3'); set('rate', '5'); set('fee', '1'); set('on', '1');
  expect(parts(host)).toEqual(before);
});

it('draws generated stacked columns: every second row and always the last, with a live legend', () => {
  const { host, set } = setup(calc() + BARS);
  const labels = () => [...host.querySelectorAll('.active-bars-list > li')].map(li => li.querySelector('.active-chart-label')!.firstChild!.textContent);
  const key = () => [...host.querySelectorAll<HTMLElement>('.active-bars-key li')].map(li => li.hidden);
  expect(labels()).toEqual(['Year 0', 'Year 2', 'Year 3']);
  expect(host.querySelector('.active-bars-list > li')!.textContent).toBe('Year 0: Paid 1,000, Growth 0, Fees 0; total 1,000');
  set('years', '6');
  expect(labels()).toEqual(['Year 0', 'Year 2', 'Year 4', 'Year 6']);
  expect(host.querySelectorAll('.active-bars-list > li')[3]!.querySelectorAll('rect')).toHaveLength(3);
  set('fee', '0');
  expect(key()).toEqual([false, false, true]);
  expect(host.querySelectorAll('.active-bars-list > li')[3]!.querySelectorAll('rect')).toHaveLength(2);
  set('on', '0');
  expect([...host.querySelectorAll<HTMLElement>('.active-bars-list > li')].every(li => li.hidden)).toBe(true);
  expect(key()).toEqual([true, true, true]);
});

it('reports a value error at the failing bar and draws nothing until it is fixed', () => {
  const md = calc() + PLAIN.replace('value=row.balance', 'value="1000 / (row.year - 2)"');
  const { host, set } = setup(md);
  const share = () => [...host.querySelectorAll('.active-bars-list .active-chart-share')].map(s => s.textContent);
  // As in a written chart, the failing bar shows the error and the others show nothing until it is fixed.
  expect(share()).toEqual(['', '', '⚠ division by zero', '']);
  expect(host.querySelector('rect')).toBeNull();
  set('years', '1');
  expect(share()).toEqual(['-500', '-1,000']);
  expect(host.querySelectorAll('rect')).toHaveLength(2);
});

it('shows an error that stops the rows in the status line', () => {
  const md = calc() + TABLE.replace('until="row.year >= years"', 'until="1 / (row.year - years + 1) > 5"');
  const { host, set } = setup(md);
  const status = host.querySelector<HTMLElement>('.active-chart-status')!;
  expect(status.textContent).toBe('⚠ until, row 3: division by zero');
  expect(cells(host)).toHaveLength(3);
  set('years', '6');
  expect(status.textContent).toBe('⚠ until, row 6: division by zero');
  expect(cells(host)).toHaveLength(6);
});

it('fills a table inside a hidden when once it is shown', () => {
  const md = calc() + '::::when[on]\n' + TABLE + '::::\n';
  const { host, set } = setup(md.replace('input on = 1', 'input on = 0'));
  expect(cells(host)).toEqual([]);
  set('on', '1');
  expect(cells(host)).toHaveLength(4);
});

it('keeps generated chart empty states consistent with written charts', () => {
  const md = calc() + PLAIN.replace('value=row.balance color=2', 'value=row.balance color=2 show=on') + BARS;
  const { host, set } = setup(md);
  set('on', '0');
  for (const fig of host.querySelectorAll('figure.active-bars')) {
    expect(fig.querySelector<HTMLElement>('.active-bars-list')!.hidden).toBe(true);
    expect(fig.querySelector('.active-chart-status')!.textContent).toBe('Nothing to show.');
  }
});

it('keeps a generated bar show error visible when its segments are all hidden', () => {
  const chart = ':::bars[One]{from=0 next="row+1" until="row>=0" limit=1}\n::bar[A]{show="1/on"}\n::segment[X]{value=2 show=0}\n:::\n';
  const { host, set } = setup(calc() + chart);
  const list = host.querySelector<HTMLElement>('.active-bars-list')!;
  expect(list.hidden).toBe(true);
  set('on', '0');
  expect(list.hidden).toBe(false);
  expect(list.querySelector<HTMLElement>('li')!.hidden).toBe(false);
  expect(list.querySelector('.active-error')!.textContent).toContain('show: division by zero');
  expect(host.querySelector<HTMLElement>('.active-chart-status')!.hidden).toBe(true);
});

it('omits an unrepresentable generated total and its text prefix', () => {
  const chart = ':::bars[One]{from=0 next="row+1" until="row>=0" limit=1}\n::bar[A]\n::segment[X]{value=1e308}\n::segment[Y]{value=1e308}\n:::\n';
  const { host } = setup(calc() + chart);
  const total = host.querySelector<HTMLElement>('.active-chart-share')!;
  expect(total.textContent).toBe('');
  expect((total.previousElementSibling as HTMLElement).hidden).toBe(true);
});

it('updates generated cells when an input behind a document array changes', () => {
  const md = '```calc\ninput n = 3 in 1..10\nxs = range(1, n)\n```\n\n:edit[N]{input=n}\n\n:::table[Totals]{from=0 next="row+1" until="row>=0" limit=1}\n::col[Row]{value=row}\n::col[Total]{value="sum(xs)"}\n:::\n';
  const { host, set } = setup(md);
  expect(host.querySelector('tbody td')!.textContent).toBe('6');
  set('n', '5');
  expect(host.querySelector('tbody td')!.textContent).toBe('15');
});

// rows= (#517): a table over a computed scan, after an optional from, follows inputs like next= does.
const scanCalc = (d = { years: 3, steps: 12 }) => `\`\`\`calc
input years = ${d.years} in 0..40
input steps = ${d.steps} in 0..40
fn step(r) r with { year: r.year + 1, balance: r.balance * 1.1 + 100 }
y0 = { year: 0, balance: 1000 }
path = scan r = y0 for i in range(1, steps) do step(r)
\`\`\`

:edit{input=years}
:edit{input=steps}

`;
const ROWS_TABLE = `:::table[From a scan]{from=y0 rows=path until="row.year >= years" limit=10 format=int}
::col[Year]{value=row.year}
::col[Balance]{value=row.balance}
:::
`;

it('rebuilds a rows= table as inputs change, exactly as the server renders it', () => {
  const { host, set } = setup(scanCalc() + ROWS_TABLE);
  const years = () => [...host.querySelectorAll('.active-table tbody tr')].map(tr => tr.firstElementChild!.textContent);
  const status = () => host.querySelector<HTMLElement>('.active-table .active-chart-status')!;
  expect(years()).toEqual(['0', '1', '2', '3']);
  const parts = (root: HTMLElement) => [...root.querySelectorAll('.active-table')].map(el => el.outerHTML);
  for (const [y, s] of [[0, 12], [7, 12], [40, 12], [40, 4], [5, 0], [9, 9]] as const) {
    set('years', String(y));
    set('steps', String(s));
    expect(parts(host), `years=${y} steps=${s}`).toEqual(parts(server(scanCalc({ years: y, steps: s }) + ROWS_TABLE)));
  }
  set('years', '40'); set('steps', '12');
  expect(years().length).toBe(10);
  expect([status().hidden, status().textContent]).toEqual([false, 'Stopped at limit=10 rows; until was not reached.']);
  set('steps', '4');
  expect(years()).toEqual(['0', '1', '2', '3', '4']);
  expect(status().hidden).toBe(true);
});

// rows= on charts: bars (plain and stacked, labels=none with format=) and line charts over the same scan follow
// the array's length as inputs change, and stay the same HTML as a fresh server render.
const ROWS_CHARTS = `:::bars[Plain from a scan]{from=y0 rows=path until="row.year >= years" limit=10 format=int}
::bar[Year {{row.year}}]{value=row.balance}
:::

:::bars[Stacked from a scan]{rows=path limit=10 labels=none format=fixed:1}
::bar[Year {{row.year}}]
::segment[Start]{value=1000}
::segment[Growth]{value="row.balance - 1000"}
:::

:::line[Line from a scan]{rows=path limit=10 x=row.year xformat=plain format=int}
::series[Balance]{value=row.balance}
:::
`;

it('rebuilds rows= bars and line charts as the array grows, shrinks and empties, exactly as the server renders them', () => {
  const { host, set } = setup(scanCalc() + ROWS_CHARTS);
  const figures = (root: HTMLElement) => [...root.querySelectorAll('figure.active-chart')].map(el => el.outerHTML);
  const bars = (i: number) => [...host.querySelectorAll('figure.active-bars')[i]!.querySelectorAll('.active-bars-list > li')].map(li => li.textContent);
  const lineRows = () => [...host.querySelectorAll('.active-line-data tbody tr')].map(tr => tr.textContent);
  const status = (i: number) => host.querySelectorAll<HTMLElement>('figure.active-chart')[i]!.querySelector<HTMLElement>(':scope > .active-chart-status')!;
  expect(bars(1)).toHaveLength(10);
  for (const [y, s] of [[3, 12], [40, 4], [40, 0], [5, 2], [40, 12], [9, 9]] as const) {
    set('years', String(y));
    set('steps', String(s));
    expect(figures(host), `years=${y} steps=${s}`).toEqual(figures(server(scanCalc({ years: y, steps: s }) + ROWS_CHARTS)));
  }
  set('years', '40'); set('steps', '2');
  expect(bars(0)).toEqual(['Year 01,000', 'Year 11,200', 'Year 21,420']);
  // format= reaches the hidden labels of the stacked bars and their accessible text.
  expect(bars(1)).toEqual(['Year 1: Start 1,000.0, Growth 200.0; total 1,200.0', 'Year 2: Start 1,000.0, Growth 420.0; total 1,420.0']);
  expect(lineRows()).toEqual(['11,200', '21,420']);
  set('steps', '0');
  expect([bars(1), status(1).hidden, status(1).textContent]).toEqual([[], false, 'Nothing to show.']);
  expect([lineRows(), status(2).hidden, status(2).textContent]).toEqual([[], false, 'Nothing to show.']);
  expect(host.querySelector('figure.active-line svg')).toBeNull();
  set('steps', '3');
  expect(bars(1)).toHaveLength(3);
  expect(lineRows()).toHaveLength(3);
  expect(status(1).hidden).toBe(true);
  expect(host.querySelector('figure.active-line svg')).not.toBeNull();
});

it('reacts to sort-only dependencies and recovers from key errors with the same table as a fresh render', () => {
  const table = `:::table[Year]{from=y0 next="step(row)" limit=4 sortBy="row.year / rate" order=desc}
::col[Year]{value=row.year}
:::
`;
  const { host, set, mounted } = setup(calc() + table);
  const check = (rate: number, order: string[]) => {
    const expected = server(calc({ years: 3, rate, fee: 1, on: 1 }) + table);
    expect(host.querySelector('.active-table')!.outerHTML).toBe(expected.querySelector('.active-table')!.outerHTML);
    expect([...host.querySelectorAll('tbody th')].map(h => h.textContent)).toEqual(order);
  };
  check(5, ['3', '2', '1', '0']);
  set('rate', '-1');
  check(-1, ['0', '1', '2', '3']);
  set('rate', '0');
  check(0, ['0', '1', '2', '3']);
  set('rate', '1');
  check(1, ['3', '2', '1', '0']);
  mounted.destroy();
});
