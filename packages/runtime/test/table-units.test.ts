// @vitest-environment jsdom
import { renderActive } from '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import { mount } from '../src/index.js';

/** Units on generated table columns and caption=hidden (#607) in the browser: the same cells as the server, on every update. */

function setup(md: string, locale = 'en-US') {
  const host = document.createElement('div');
  host.innerHTML = renderActive(md, { locale }).html;
  document.body.append(host);
  mount(host, { locale });
  const set = (name: string, value: string) => {
    const el = host.querySelector<HTMLInputElement>(`input[data-active-input="${name}"]`)!;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  return { host, set };
}

/** The server's HTML for the document, parsed like the runtime's page. */
function server(md: string, locale = 'en-US'): HTMLElement {
  const el = document.createElement('div');
  el.innerHTML = renderActive(md, { locale }).html;
  return el;
}

const calc = (d = { years: 3, spend: 1500, start: 1234.5 }) => `\`\`\`calc
input years = ${d.years} in 0..40
input spend = ${d.spend} in -5000..5000
input start = ${d.start} in -9999..9999
fn step(r) r with { year: r.year + 1, net: r.net - spend, share: r.share - 40 }
y0 = { year: 0, net: start, share: 55.5 }
path = scan r = y0 for i in range(1, years) do step(r)
\`\`\`

:edit{input=years}
:edit{input=spend}
:edit{input=start}

`;

const COLS = `::col[Year]{value=row.year suffix=" yr"}
::col[Net]{value=row.net format=int prefix="$"}
::col[Net, exact]{value=row.net format=fixed:2 prefix='<&"' suffix=" net"}
::col[Per year]{value="row.net / row.year" format=int prefix="$" suffix=" a year"}
::col[Share]{value=row.share format=fixed:1 suffix=" %"}
::col[Bare]{value=row.net format=int}
:::
`;
const TABLE = `:::table[Net by year]{from=y0 next="step(row)" until="row.year >= years" limit=10 caption=hidden}\n${COLS}`;
const ROWS = `:::table[Net from a scan]{rows=path limit=10 sortBy=row.net order=desc}\n${COLS}`;

const cells = (root: HTMLElement, table = 0) => [...root.querySelectorAll('.active-table')[table]!.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(td => td.textContent));
const tables = (root: HTMLElement) => [...root.querySelectorAll('.active-table')].map(el => el.outerHTML);

it('rebuilds the cells the server wrote: the runtime\'s text is the SSR text', () => {
  const md = calc() + TABLE + ROWS;
  const html = renderActive(md, { locale: 'en-US' }).html;
  const { host, set } = setup(md);
  // Mounting keeps the server's rows; an input change and back makes the runtime build every row itself.
  const mounted = host.querySelector('tbody tr');
  set('years', '4'); set('years', '3');
  expect(host.querySelector('tbody tr')).not.toBe(mounted);
  expect(tables(host)).toEqual(tables(server(md)));
  // Each rebuilt cell is one text node, the same text the server wrote into the HTML.
  const rendered = [...html.matchAll(/<t[dh](?: [^>]*)?>([^<]*)<\/t[dh]>/g)].map(m => m[1]!);
  const live = [...host.querySelectorAll('thead th, tbody th, tbody td')];
  expect(live.every(cell => cell.childNodes.length === 1 && cell.firstChild!.nodeType === 3)).toBe(true);
  const escaped = (text: string) => text.replace(/&/g, '&#x26;').replace(/</g, '&#x3C;');
  expect(live.map(cell => escaped(cell.textContent!))).toEqual(rendered);
  expect(cells(host)[1]).toEqual(['1 yr', '-$266', '-<&"265.50 net', '-$266 a year', '15.5 %', '-266']);
});

it('keeps the units when an input changes and when the number of rows changes', () => {
  const { host, set } = setup(calc() + TABLE + ROWS);
  expect(cells(host)).toEqual([
    ['0 yr', '$1,235', '<&"1,234.50 net', '⚠ division by zero', '55.5 %', '1,235'],
    ['1 yr', '-$266', '-<&"265.50 net', '-$266 a year', '15.5 %', '-266'],
    ['2 yr', '-$1,766', '-<&"1,765.50 net', '-$883 a year', '-24.5 %', '-1,766'],
    ['3 yr', '-$3,266', '-<&"3,265.50 net', '-$1,089 a year', '-64.5 %', '-3,266'],
  ]);
  set('spend', '-100');
  expect(cells(host).map(r => r[1])).toEqual(['$1,235', '$1,335', '$1,435', '$1,535']);
  set('years', '1');
  expect(cells(host)).toEqual([
    ['0 yr', '$1,235', '<&"1,234.50 net', '⚠ division by zero', '55.5 %', '1,235'],
    ['1 yr', '$1,335', '<&"1,334.50 net', '$1,335 a year', '15.5 %', '1,335'],
  ]);
  set('years', '6');
  expect(cells(host)).toHaveLength(7);
  expect(cells(host)[6]).toEqual(['6 yr', '$1,835', '<&"1,834.50 net', '$306 a year', '-184.5 %', '1,835']);
  // The second table reads an array: its rows follow the same inputs, sorted by value, units in place.
  expect(cells(host, 1).map(r => r.slice(0, 2))).toEqual([['6 yr', '$1,835'], ['5 yr', '$1,735'], ['4 yr', '$1,635'], ['3 yr', '$1,535'], ['2 yr', '$1,435'], ['1 yr', '$1,335']]);
  set('years', '0');
  expect(cells(host)).toEqual([['0 yr', '$1,235', '<&"1,234.50 net', '⚠ division by zero', '55.5 %', '1,235']]);
});

it('puts the sign in front of the prefix after an update, and shows none for a value that rounds to zero', () => {
  const { host, set } = setup(calc({ years: 1, spend: 0, start: 500 }) + TABLE);
  const net = () => cells(host).map(r => [r[1], r[2], r[5]]);
  expect(net()).toEqual([['$500', '<&"500.00 net', '500'], ['$500', '<&"500.00 net', '500']]);
  set('start', '-1234.5');
  expect(net()).toEqual([['-$1,235', '-<&"1,234.50 net', '-1,235'], ['-$1,235', '-<&"1,234.50 net', '-1,235']]);
  set('start', '-0.004');
  expect(net()).toEqual([['$0', '<&"0.00 net', '0'], ['$0', '<&"0.00 net', '0']]);
  set('start', '0');
  expect(net()).toEqual([['$0', '<&"0.00 net', '0'], ['$0', '<&"0.00 net', '0']]);
  set('start', '-0.4');
  expect(net()).toEqual([['$0', '-<&"0.40 net', '0'], ['$0', '-<&"0.40 net', '0']]);
});

it('rebuilds exactly the table the server renders for the same inputs, in LTR and RTL locales', () => {
  for (const locale of ['en-US', 'fi-FI', 'fa-IR', 'ar-EG', 'he-IL']) {
    const { host, set } = setup(calc() + TABLE + ROWS, locale);
    const before = tables(host);
    for (const d of [{ years: 7, spend: -250.25, start: -40 }, { years: 0, spend: 1500, start: 0 }, { years: 12, spend: 4999, start: 9999 }]) {
      // The boxes are plain number inputs: the values are typed as numbers in any locale.
      set('years', String(d.years)); set('spend', String(d.spend)); set('start', String(d.start));
      expect(tables(host), `${locale} ${JSON.stringify(d)}`).toEqual(tables(server(calc(d) + TABLE + ROWS, locale)));
    }
    set('years', '3'); set('spend', '1500'); set('start', '1234.5');
    expect(tables(host), locale).toEqual(before);
    host.remove();
  }
});

it('keeps a hidden caption hidden, and the table named, across updates', () => {
  const { host, set } = setup(calc() + TABLE + ROWS);
  const captions = () => [...host.querySelectorAll('caption')].map(c => [c.className, c.textContent]);
  const expected = [['active-chart-title active-visually-hidden', 'Net by year'], ['active-chart-title', 'Net from a scan']];
  const first = host.querySelector('caption');
  expect(captions()).toEqual(expected);
  set('years', '9'); set('spend', '-3');
  expect(captions()).toEqual(expected);
  set('years', '0');
  expect(captions()).toEqual(expected);
  // The same element: the runtime rebuilds the body only.
  expect(host.querySelector('caption')).toBe(first);
  expect([...host.querySelectorAll('.active-table-scroll')].map(s => s.getAttribute('aria-label'))).toEqual(['Net by year', 'Net from a scan']);
});

it('ignores units the renderer would refuse, and never reads them as markup', () => {
  const md = calc() + `:::table[Net by year]{from=y0 next="step(row)" limit=2}\n::col[Year]{value=row.year}\n::col[Net]{value=row.net format=int prefix="$"}\n:::\n`;
  const page = (prefix: string, suffix: string) => {
    const host = server(md);
    const head = host.querySelectorAll<HTMLElement>('thead th')[1]!;
    head.dataset.activeCellPrefix = prefix;
    head.dataset.activeCellSuffix = suffix;
    document.body.append(host);
    mount(host, { locale: 'en-US' });
    // The units are read once, at mount; any change rebuilds the rows with them.
    const start = host.querySelector<HTMLInputElement>('input[data-active-input="start"]')!;
    start.value = '-1234.5';
    start.dispatchEvent(new Event('input', { bubbles: true }));
    return host;
  };
  // Both texts are too long (17 characters and more): dropped, as if absent.
  expect(cells(page('x'.repeat(17), '<img src=x onerror=alert(1)>'))).toEqual([['0', '-1,235'], ['1', '-2,735']]);
  expect(cells(page('   ', ''))).toEqual([['0', '-1,235'], ['1', '-2,735']]);
  const markup = page('$', '<b>x</b>');
  expect(cells(markup)).toEqual([['0', '-$1,235<b>x</b>'], ['1', '-$2,735<b>x</b>']]);
  expect(markup.querySelector('tbody b')).toBeNull();
});

it(':value keeps its units on every update, as the server wrote them (#635)', () => {
  const md = '```calc\ninput a = 5 in -10..10\n```\n\n:edit{input=a}\n\nNet :value[a]{format=int prefix="$" suffix=" net"}\n';
  const { host, set } = setup(md);
  const out = () => host.querySelector('output[data-active-value]')!.textContent;
  expect(out()).toBe(server(md).querySelector('output[data-active-value]')!.textContent);
  expect(out()).toBe('$5 net');
  set('a', '-7');
  expect(out()).toBe('-$7 net');
  set('a', '0');
  expect(out()).toBe('$0 net');
});
