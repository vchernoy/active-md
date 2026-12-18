// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

/** Generated tables from computed records (#517): rows= after an optional from=. */

const calc = (stop = 99, steps = 12) => `\`\`\`calc
input stop = ${stop} in 0..99
input steps = ${steps} in 0..40
fn step(r) r with { year: r.year + 1, paid: r.paid + 100, balance: r.balance * 1.1 + 100 }
y0 = { year: 0, paid: 1000, balance: 1000 }
path = scan r = y0 for i in range(1, steps) do step(r)
\`\`\`
`;
// The calc block is lines 1–7; a document's first directive is on line 9.
const COLS = '::col[Year]{value=row.year}\n::col[Paid]{value=row.paid format=int}\n::col[Balance]{value=row.balance format=fixed:2}';
const table = (attrs: string, cols = COLS) => `:::table[Year by year]{${attrs}}\n${cols}\n:::\n`;
const render = (md: string) => renderActive(md, { locale: 'en-US' });
const dom = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d; };
const bodyOf = (html: string) => {
  const box = dom(html).querySelector<HTMLElement>('.active-table')!;
  return { rows: [...box.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(c => c.textContent)), status: box.querySelector<HTMLElement>('.active-chart-status')!, box };
};
const messages = (md: string) => render(md).messages.map(m => [m.line, m.severity, m.message]);

describe(':::table rows=', () => {
  it('shows from and then the computed rows, exactly as next= does: a cutoff on the prefix, a later one, and the limit', () => {
    for (const stop of [0, 3, 99]) {
      for (const every of [1, 3]) {
        const viaNext = render(calc(stop) + '\n' + table(`from=y0 next="step(row)" until="row.year >= stop" limit=10 every=${every}`));
        const viaRows = render(calc(stop) + '\n' + table(`from=y0 rows=path until="row.year >= stop" limit=10 every=${every}`));
        const a = bodyOf(viaNext.html), b = bodyOf(viaRows.html);
        expect(b.rows, `stop=${stop} every=${every}`).toEqual(a.rows);
        expect([b.status.hidden, b.status.textContent]).toEqual([a.status.hidden, a.status.textContent]);
        expect(viaRows.messages.map(m => [m.severity, m.message.replace('rows', 'X')])).toEqual(viaNext.messages.map(m => [m.severity, m.message.replace('rows', 'X')]));
      }
    }
    const cut = bodyOf(render(calc(0) + '\n' + table('from=y0 rows=path until="row.year >= stop" limit=10')).html);
    expect(cut.rows).toEqual([['0', '1,000', '1,000.00']]);
    const later = bodyOf(render(calc(3) + '\n' + table('from=y0 rows=path until="row.year >= stop" limit=10')).html);
    expect(later.rows.map(r => r[0])).toEqual(['0', '1', '2', '3']);
    const full = render(calc(99) + '\n' + table('from=y0 rows=path until="row.year >= stop" limit=10'));
    expect(bodyOf(full.html).rows.length).toBe(10);
    expect(bodyOf(full.html).status.textContent).toBe('Stopped at limit=10 rows; until was not reached.');
    expect(full.messages.map(m => [m.line, m.severity, m.message])).toEqual([[9, 'warning', 'table "Year by year": until was not reached within limit=10 rows; the rows stop there']]);
  });

  it('carries rows= for the runtime, without next=', () => {
    const { box } = bodyOf(render(calc() + '\n' + table('from=y0 rows=path until="row.year >= stop" limit=10')).html);
    expect(box.dataset).toMatchObject({ activeRowFrom: 'y0', activeRowRows: 'path', activeRowUntil: 'row.year >= stop', activeRowLimit: '10' });
    expect(box.dataset.activeRowNext).toBeUndefined();
  });

  it('ends after the last record when rows runs out first: no note and no warning', () => {
    const r = render(calc(99, 3) + '\n' + table('from=y0 rows=path until="row.year >= stop" limit=10'));
    expect(r.messages).toEqual([]);
    const b = bodyOf(r.html);
    expect(b.rows.map(row => row[0])).toEqual(['0', '1', '2', '3']);
    expect(b.status.hidden).toBe(true);
    // At exactly limit rows with until still false, the note shows, as with next=.
    const exact = render(calc(99, 3) + '\n' + table('from=y0 rows=path until="row.year >= stop" limit=4'));
    expect(bodyOf(exact.html).status.textContent).toBe('Stopped at limit=4 rows; until was not reached.');
    expect(exact.messages.map(m => m.severity)).toEqual(['warning']);
    // An empty source shows only the prefix.
    expect(bodyOf(render(calc(99, 0) + '\n' + table('from=y0 rows=path limit=10')).html).rows.map(row => row[0])).toEqual(['0']);
  });

  it('takes rows= without from=, and arrays of numbers', () => {
    const r = render(calc() + '\n' + table('rows=path until="row.year >= 2" limit=10'));
    expect(r.messages).toEqual([]);
    expect(bodyOf(r.html).rows.map(row => row[0])).toEqual(['1', '2']);
    const n = render(calc() + '\n' + table('from=0 rows="range(1, 4)" limit=10', '::col[N]{value=row}\n::col[Square]{value="row * row"}'));
    expect(n.messages).toEqual([]);
    expect(bodyOf(n.html).rows).toEqual([['0', '0'], ['1', '1'], ['2', '4'], ['3', '9'], ['4', '16']]);
    const without = render(calc() + '\n' + table('rows="for p in path if p.year > 9 do p.paid" limit=10', '::col[Paid]{value=row}'));
    // steps goes up to 40, so the filtered path can have up to 40 rows: more than limit=10 shows (length analysis).
    expect(without.messages.map(m => [m.severity, m.message])).toEqual([['warning', 'table "Year by year": rows can have up to 40 elements, more than limit=10 shows; the rows past the limit are cut without a note (raise limit to 40, or add until=)']]);
    expect(bodyOf(without.html).rows).toEqual([['2,000'], ['2,100'], ['2,200']]);
  });

  it('refuses next= with rows=, and rows that are not rows of from', () => {
    const errors = (attrs: string, cols?: string) => messages(calc() + '\n' + table(attrs, cols)).filter(m => m[1] === 'error').map(m => m[2]);
    expect(errors('from=y0 next="step(row)" rows=path limit=10')).toEqual(['a generated table takes next= or rows=, not both: rows= already lists the rows after from=']);
    expect(errors('rows="" limit=10')).toEqual(['rows needs a calc expression that gives an array of rows, e.g. rows=years']);
    expect(errors('from="" rows=path limit=10')).toEqual(['from needs a calc expression, the row before the rows, e.g. from=start']);
    expect(errors('from=y0 rows=path')).toEqual(['a generated table needs limit=, the most rows it may make (a whole number from 1 to 200)']);
    expect(errors('limit=10')[0]).toContain('or rows= (an array of rows, e.g. rows=years)');
    expect(errors('rows=y0 limit=10')).toEqual(['table "Year by year": rows: rows needs an array of rows, such as a scan result; this is a record']);
    expect(errors('rows=stop limit=10')).toEqual(['table "Year by year": rows: rows needs an array of rows, such as a scan result; this is a number']);
    expect(errors('from=y0 rows="range(1, 3)" limit=10')).toEqual(['table "Year by year": rows: every element of rows must be a record { year, paid, balance }, like from; its elements are numbers']);
    expect(errors('from=1 rows=path limit=10', '::col[N]{value=1}')).toEqual(['table "Year by year": rows: every element of rows must be a number, like from; its elements are records { year, paid, balance }']);
    expect(errors('from="{ year: 0 }" rows=path limit=10')[0]).toMatch(/^table "Year by year": rows: every element of rows must be a record with the same fields as from: \{ year \} and \{ year, paid, balance \}/);
    expect(errors('rows="for i in range(1, 3) do row" limit=10')[0]).toContain('"row" is the current row; rows gives the rows, so it can\'t read row');
    expect(errors('rows=path limit=10', '::col[X]{value=row.nope}')[0]).toMatch(/^table "Year by year", column "X": /);
    // Charts take rows= too (chart-rows.test.ts).
    const bars = messages(calc() + '\n:::bars[B]{from=y0 rows=path until="row.year >= stop" limit=10}\n::bar[Y]{value=row.paid}\n:::\n').filter(m => m[1] === 'error');
    expect(bars).toEqual([]);
  });

  it('computes the scan in full and cuts only the display', () => {
    const md = calc(2) + 'Last :value[path[len(path) - 1].year]\n\n' + table('from=y0 rows=path until="row.year >= stop" limit=10');
    const d = dom(render(md).html);
    expect(d.querySelector('output[data-active-value="path[len(path) - 1].year"]')!.textContent).toBe('12');
    expect(d.querySelectorAll('tbody tr').length).toBe(3);
  });
});
