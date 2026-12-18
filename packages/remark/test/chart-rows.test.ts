// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

/** Charts from computed records: rows= on generated :::bars (plain and stacked) and :::line, as on :::table (#517). */

const calc = (stop = 99, steps = 6) => `\`\`\`calc
input stop = ${stop} in 0..99
input steps = ${steps} in 0..8
fn step(r) r with { year: r.year + 1, paid: r.paid + 100, balance: r.balance * 1.1 + 100 }
y0 = { year: 0, paid: 1000, balance: 1000 }
path = scan r = y0 for i in range(1, steps) do step(r)
\`\`\`
`;
// The calc block is lines 1–7; a document's first directive is on line 9.
const PLAIN = (attrs: string) => `:::bars[Balance]{${attrs} format=int}\n::bar[Year {{row.year}}]{value=row.balance}\n:::\n`;
const STACKED = (attrs: string) => `:::bars[Parts]{${attrs} labels=none format=int}\n::bar[Year {{row.year}}]\n::segment[Paid]{value=row.paid}\n::segment[Growth]{value="row.balance - row.paid"}\n:::\n`;
const LINE = (attrs: string) => `:::line[Balance]{${attrs} x=row.year xformat=plain format=int}\n::series[Balance]{value=row.balance}\n::series[Paid]{value=row.paid}\n:::\n`;
const render = (md: string) => renderActive(md, { locale: 'en-US' });
const dom = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d; };
const messages = (md: string) => render(md).messages.map(m => [m.line, m.severity, m.message]);
/** A chart's visible text, its accessible texts and status, for comparing a rows= chart with its next= twin. */
const chartOf = (html: string) => {
  const fig = dom(html).querySelector<HTMLElement>('figure.active-chart')!;
  const status = fig.querySelector<HTMLElement>(':scope > .active-chart-status')!;
  return {
    items: [...fig.querySelectorAll('.active-bars-list > li, .active-line-data tbody tr')].map(li => li.textContent),
    values: fig.dataset.activeBarValues ?? fig.dataset.activeLineValues,
    status: [status.hidden, status.textContent],
    fig,
  };
};

describe('rows= on charts', () => {
  for (const [name, chart] of [['plain bars', PLAIN], ['stacked bars', STACKED], ['line', LINE]] as const) {
    it(`${name}: shows from and the computed rows exactly as next= does, with until, every and the limit`, () => {
      for (const stop of [0, 3, 99]) {
        for (const every of [1, 2]) {
          const viaNext = render(calc(stop, 8) + '\n' + chart(`from=y0 next="step(row)" until="row.year >= stop" limit=6 every=${every}`));
          const viaRows = render(calc(stop, 8) + '\n' + chart(`from=y0 rows=path until="row.year >= stop" limit=6 every=${every}`));
          const a = chartOf(viaNext.html), b = chartOf(viaRows.html);
          expect(b.items, `stop=${stop} every=${every}`).toEqual(a.items);
          expect(b.values).toEqual(a.values);
          expect(b.status).toEqual(a.status);
          expect(viaRows.messages).toEqual(viaNext.messages);
        }
      }
      const { fig } = chartOf(render(calc() + '\n' + chart('from=y0 rows=path until="row.year >= stop" limit=10')).html);
      expect(fig.dataset).toMatchObject({ activeRowFrom: 'y0', activeRowRows: 'path', activeRowUntil: 'row.year >= stop', activeRowLimit: '10' });
      expect(fig.dataset.activeRowNext).toBeUndefined();
    });

    it(`${name}: takes rows= without from=, ends after the last element with no note, and an empty array is an empty chart`, () => {
      const short = render(calc(99, 3) + '\n' + chart('rows=path limit=10'));
      expect(short.messages).toEqual([]);
      const s = chartOf(short.html);
      expect(s.items).toHaveLength(3);
      expect(s.status).toEqual([true, '']);
      // steps=0 for this reader: range(1, 0) is empty, so the chart has no rows (not an error).
      const empty = render(calc(99, 0) + '\n' + chart('rows=path limit=10'));
      expect(empty.messages).toEqual([]);
      const e = chartOf(empty.html);
      expect(e.items).toEqual([]);
      expect(e.status).toEqual([false, 'Nothing to show.']);
    });
  }

  it('applies format= to hidden labels (labels=none) and to the accessible text of rows= bars', () => {
    const { fig } = chartOf(render(calc(99, 2) + '\n' + STACKED('rows=path limit=10')).html);
    const first = fig.querySelector('.active-bars-list > li')!;
    expect(first.textContent).toBe('Year 1: Paid 1,100, Growth 100; total 1,200');
    expect(first.querySelector('.active-bar-parts')!.classList.contains('active-visually-hidden')).toBe(true);
    const plain = chartOf(render(calc(99, 2) + '\n' + `:::bars[B]{rows=path limit=10 labels=none format=fixed:1}\n::bar[Y{{row.year}}]{value=row.balance}\n:::\n`).html);
    expect(plain.items).toEqual(['Y11,200.0', 'Y21,420.0']);
  });

  it('takes arrays of numbers', () => {
    const r = render(calc() + '\n:::bars[Squares]{rows="range(1, 4)" limit=4}\n::bar[{{row}}]{value="row * row"}\n:::\n');
    expect(r.messages).toEqual([]);
    expect(chartOf(r.html).values).toBe('1,4,9,16');
    const l = render(calc() + '\n:::line[Squares]{from=0 rows="range(1, 3)" limit=4}\n::series[Square]{value="row * row"}\n:::\n');
    expect(l.messages).toEqual([]);
    expect(chartOf(l.html).items).toEqual(['00', '11', '24', '39']);
  });

  it('refuses what tables refuse, with the same messages', () => {
    const errors = (md: string) => messages(calc() + '\n' + md).filter(m => m[1] === 'error').map(m => m[2]);
    expect(errors(PLAIN('from=y0 next="step(row)" rows=path limit=10'))).toEqual(['a generated bars chart takes next= or rows=, not both: rows= already lists the rows after from=']);
    expect(errors(LINE('from=y0 next="step(row)" rows=path limit=10'))).toEqual(['a generated line chart takes next= or rows=, not both: rows= already lists the rows after from=']);
    expect(errors(PLAIN('rows="" limit=10'))).toEqual(['rows needs a calc expression that gives an array of rows, e.g. rows=years']);
    expect(errors(LINE('from="" rows=path limit=10'))).toEqual(['from needs a calc expression, the row before the rows, e.g. from=start']);
    expect(errors(STACKED('rows=path'))).toEqual(['a generated bars chart needs limit=, the most rows it may make (a whole number from 1 to 200)']);
    expect(errors(PLAIN('rows=y0 limit=10'))).toEqual(['bars "Balance": rows: rows needs an array of rows, such as a scan result; this is a record']);
    expect(errors(LINE('from=y0 rows="range(1, 3)" limit=10'))).toEqual(['line "Balance": rows: every element of rows must be a record { year, paid, balance }, like from; its elements are numbers']);
    expect(errors(PLAIN('rows="[[1, 2], [3]]" limit=10'))[0]).toBe('bars "Balance": rows: rows needs an array of numbers or of records; this is an array of arrays: give each row a number or a record, such as for row in … do { total: sum(row) }');
    expect(errors(LINE('rows="[[1, 2], [3]]" limit=10'))[0]).toMatch(/^line "Balance": rows: rows needs an array of numbers or of records; this is an array of arrays/);
    expect(errors(STACKED('rows="for i in range(1, 3) do row" limit=10'))[0]).toContain('"row" is the current row; rows gives the rows, so it can\'t read row');
    expect(errors(PLAIN('rows=path limit=10').replace('row.balance', 'row.nope'))[0]).toMatch(/^bars "Balance", value: /);
    expect(errors(':::bars[B]{rows=path limit=10}\n::bar[A]{value=row.paid}\n::bar[B]{value=1}\n:::\n')).toEqual(['a generated bars chart has one ::bar line, the template of every bar; its rows come from from= and next=, or rows=']);
  });

  it('charges rows= charts by limit, as next= charts', () => {
    const many = Array.from({ length: 11 }, () => PLAIN('rows=path limit=200')).join('\n');
    expect(messages(calc() + '\n' + many).filter(m => m[1] === 'error').map(m => m[2])).toEqual(['document exceeds 2000 bars and segments in total (this generated chart can show 200)']);
  });
});

describe('rows= length analysis', () => {
  const warnings = (md: string) => messages(md).filter(m => m[1] === 'warning').map(m => [m[0], m[2]]);
  it('warns when rows is always empty', () => {
    const md = (rows: string, from = '') => '```calc\ninput n = 3 in 1..9\nflag = 2 > 3\nxs = if not flag then [] else [1, 2]\n```\n\n'
      + `:::bars[Balance]{${from}rows=${rows} limit=10}\n::bar[{{row}}]{value=row}\n:::\n`;
    expect(warnings(md('"range(5, 4)"'))).toEqual([[7, 'bars "Balance": rows is always an empty array, so nothing is shown']]);
    expect(warnings(md('"for x in range(n, n - 1) do x"'))).toEqual([[7, 'bars "Balance": rows is always an empty array, so nothing is shown']]);
    expect(warnings(md('xs', 'from=0 '))).toEqual([[7, 'bars "Balance": rows is always an empty array, so only the from row is shown']]);
    // Empty for some inputs only, or unknown: no warning.
    expect(warnings(md('"range(4, n)"'))).toEqual([]);
    expect(warnings(md('"for x in range(1, n) if x > 99 do x"'))).toEqual([]);
  });

  it('warns when, without until, rows can have more rows than limit shows', () => {
    const md = (attrs: string) => calc() + '\n' + LINE(attrs);
    // steps is 0..8: path has up to 8 elements, plus from.
    expect(warnings(md('from=y0 rows=path limit=9'))).toEqual([]);
    expect(warnings(md('from=y0 rows=path limit=8'))).toEqual([[9, 'line "Balance": rows can have up to 8 elements after from, more than limit=8 shows; the rows past the limit are cut without a note (raise limit to 9, or add until=)']]);
    expect(warnings(md('rows=path limit=5'))).toEqual([[9, 'line "Balance": rows can have up to 8 elements, more than limit=5 shows; the rows past the limit are cut without a note (raise limit to 8, or add until=)']]);
    // A filter keeps the largest length; until= is checked at render instead.
    expect(warnings(md('rows="for p in path if p.year > 2 do p" limit=5'))).toHaveLength(1);
    expect(warnings(calc(3) + '\n' + LINE('rows=path until="row.year >= stop" limit=5'))).toEqual([]);
    // Past the most rows a generator may make.
    const big = '```calc\ninput n = 3 in 1..500\n```\n\n:::bars[Balance]{rows="range(1, n)" limit=200}\n::bar[{{row}}]{value=row}\n:::\n';
    expect(warnings(big)).toEqual([[5, 'bars "Balance": rows can have up to 500 elements, more than limit=200 shows; the rows past the limit are cut without a note (limit can be at most 200: shorten rows, or add until=)']]);
    // Related ends are exact: range(n, n + 4) always has 5 elements.
    expect(warnings('```calc\ninput n = 3 in 1..500\n```\n\n:::bars[Balance]{rows="range(n, n + 4)" limit=5}\n::bar[{{row}}]{value=row}\n:::\n')).toEqual([]);
  });

  it('applies to tables too', () => {
    const md = calc() + '\n:::table[T]{rows=path limit=4}\n::col[Year]{value=row.year}\n:::\n';
    expect(warnings(md)).toEqual([[9, 'table "T": rows can have up to 8 elements, more than limit=4 shows; the rows past the limit are cut without a note (raise limit to 8, or add until=)']]);
  });
});
