// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderActive } from '../src/index.js';
import { MAX_TABLE_CELLS, generatedTable, labelText, parseLabelTemplate, rowCapacity, rowsStatus } from '../src/generator.js';

/** Generated rows (#365): :::table and generated :::bars at render. */

const CALC = `\`\`\`calc
input years = 3 in 0..40
fn step(r) r with { year: r.year + 1, paid: r.paid + 100, balance: r.balance * 1.1 + 100 }
y0 = { year: 0, paid: 1000, balance: 1000 }
\`\`\`
`;
// The calc block is lines 1–5; a document's first directive is on line 7.
const render = (body: string) => renderActive(`${CALC}\n${body}`, { locale: 'en-US' });
const messages = (body: string) => render(body).messages.map(m => [m.line, m.severity, m.message]);
const dom = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d; };
const TABLE = (attrs = 'from=y0 next="step(row)" until="row.year >= years" limit=10', cols = '::col[Year]{value=row.year}\n::col[Balance]{value=row.balance format=int}') => `:::table[Year by year]{${attrs}}\n${cols}\n:::\n`;

describe('shared pieces', () => {
  it('bounds a generator by its shown-row capacity', () => {
    expect(rowCapacity(40, 1)).toBe(40);
    expect(rowCapacity(40, 5)).toBe(9);
    expect(rowCapacity(41, 5)).toBe(10);
    expect(rowCapacity(1, 1)).toBe(1);
    expect(rowCapacity(200, 200)).toBe(2);
  });

  it('words the status line', () => {
    expect(rowsStatus({ kind: 'until' }, 10, true)).toBe('');
    expect(rowsStatus({ kind: 'max' }, 10, false)).toBe('');
    expect(rowsStatus({ kind: 'max' }, 10, true)).toBe('Stopped at limit=10 rows; until was not reached.');
    expect(rowsStatus({ kind: 'error', part: 'next', row: 2, message: 'boom' }, 10, true)).toBe('⚠ next, row 3: boom');
    expect(rowsStatus({ kind: 'error', part: 'from', row: 0, message: 'boom' }, 10, true)).toBe('⚠ from: boom');
    expect(rowsStatus({ kind: 'error', part: 'rows', row: 2, message: 'boom' }, 10, true)).toBe('⚠ rows, row 3: boom');
  });

  it('checks a label template from the page strictly, and fills it in', () => {
    expect(parseLabelTemplate('["Year ",{"expression":"row.year","format":"int"}]')).toEqual(['Year ', { expression: 'row.year', format: 'int' }]);
    for (const bad of [undefined, '', 'nope', '{}', '[1]', '[{"expression":1}]', '[{"expression":"a","x":1}]', '[{"expression":"a","format":2}]', '[null]', JSON.stringify(Array(65).fill('a'))]) expect(parseLabelTemplate(bad)).toBeUndefined();
    expect(labelText(['Y', { expression: 'a', format: 'fixed:1' }], [{ kind: 'value', value: 2 }], 'en-US')).toEqual({ text: 'Y2.0', content: ['Y2.0'] });
    expect(labelText(['Y', { expression: 'a' }], [{ kind: 'error', message: 'bad' }], 'en-US')).toEqual({ text: '⚠ bad', content: ['⚠ bad'], error: 'bad' });
  });

  it('builds table rows with a row header, formats and error cells', () => {
    const t = generatedTable({ count: 2, shown: [0, 1], cells: [[{ kind: 'value', value: 0 }, { kind: 'value', value: 1234.5 }], [{ kind: 'value', value: 1 }, { kind: 'error', message: 'x' }]], end: { kind: 'until' } }, [{ kind: 'int' }, { kind: 'int' }], 'en-US', 5, true);
    expect(t.rows).toEqual([
      { tag: 'tr', children: [{ tag: 'th', props: { scope: 'row' }, children: ['0'] }, { tag: 'td', props: {}, children: ['1,235'] }] },
      { tag: 'tr', children: [{ tag: 'th', props: { scope: 'row' }, children: ['1'] }, { tag: 'td', props: { className: ['active-error'] }, children: ['⚠ x'] }] },
    ]);
    expect(t.errors).toEqual([{ column: 1, row: 1, message: 'x' }]);
  });
});

describe(':::table', () => {
  it('renders an accessible table with one row per generated row, until included', () => {
    const r = render(TABLE());
    expect(r.messages).toEqual([]);
    const d = dom(r.html);
    const box = d.querySelector<HTMLElement>('.active-table')!;
    expect(box.dataset).toMatchObject({ activeChart: 'table', activeRowFrom: 'y0', activeRowNext: 'step(row)', activeRowUntil: 'row.year >= years', activeRowLimit: '10' });
    const scroll = box.querySelector('.active-table-scroll')!;
    expect([scroll.getAttribute('role'), scroll.getAttribute('tabindex'), scroll.getAttribute('aria-label')]).toEqual(['region', '0', 'Year by year']);
    expect(box.querySelector('caption')!.textContent).toBe('Year by year');
    expect([...box.querySelectorAll('thead th')].map(th => [th.getAttribute('scope'), th.textContent, th.getAttribute('data-active-cell'), th.getAttribute('data-active-format')])).toEqual([
      ['col', 'Year', 'row.year', null], ['col', 'Balance', 'row.balance', 'int'],
    ]);
    expect([...box.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(c => `${c.tagName}:${c.textContent}`))).toEqual([
      ['TH:0', 'TD:1,000'], ['TH:1', 'TD:1,200'], ['TH:2', 'TD:1,420'], ['TH:3', 'TD:1,662'],
    ]);
    expect(box.querySelector<HTMLElement>('.active-chart-status')!.hidden).toBe(true);
  });

  it('shows every Nth row and the last; a table-wide format applies to columns without their own', () => {
    const d = dom(render(TABLE('from=y0 next="step(row)" until="row.year >= 7" limit=20 every=3 format=fixed:1', '::col[Year]{value=row.year format=int}\n::col[Paid]{value=row.paid}')).html);
    expect([...d.querySelectorAll('tbody tr')].map(tr => tr.textContent)).toEqual(['01,000.0', '31,300.0', '61,600.0', '71,700.0']);
    expect(d.querySelector<HTMLElement>('.active-table')!.dataset.activeRowEvery).toBe('3');
  });

  it('reports a failing cell at its column line, once per column, and shows it in the cell', () => {
    const body = TABLE(undefined, '::col[Year]{value=row.year}\n::col[Per year]{value="row.paid / row.year"}');
    expect(messages(body)).toEqual([[9, 'error', 'table "Year by year", column "Per year" (row 1): division by zero']]);
    expect(dom(render(body).html).querySelector('tbody td.active-error')!.textContent).toBe('⚠ division by zero');
    // A column that fails in every row is reported once, at its first row; every cell shows it.
    const all = TABLE(undefined, '::col[Year]{value=row.year}\n::col[Bad]{value="1 / (row.year - row.year)"}');
    expect(messages(all)).toEqual([[9, 'error', 'table "Year by year", column "Bad" (row 1): division by zero']]);
    expect(dom(render(all).html).querySelectorAll('tbody td.active-error')).toHaveLength(4);
  });

  it('stops at the limit with a warning and a status line when until is never reached', () => {
    const body = TABLE('from=y0 next="step(row)" until="row.year >= 50" limit=4');
    expect(messages(body)).toEqual([[7, 'warning', 'table "Year by year": until was not reached within limit=4 rows; the rows stop there']]);
    const status = dom(render(body).html).querySelector<HTMLElement>('.active-chart-status')!;
    expect([status.hidden, status.textContent]).toEqual([false, 'Stopped at limit=4 rows; until was not reached.']);
  });

  it('reports an error that stops the rows at the table', () => {
    const body = TABLE('from=y0 next="step(row)" until="1 / (row.year - 1) > 9" limit=10');
    expect(messages(body)).toEqual([[7, 'error', 'table "Year by year": until (row 2): division by zero']]);
    expect(dom(render(body).html).querySelectorAll('tbody tr')).toHaveLength(2);
  });

  it.each([
    ['from=y0 next="step(row)"', 'a generated table needs limit=, the most rows it may make (a whole number from 1 to 200)'],
    ['next="step(row)" limit=5', 'a generated table needs from= (the first row) and next= (the row after row), e.g. from=start next="step(row)", or rows= (an array of rows, e.g. rows=years)'],
    ['from=y0 limit=5', 'a generated table needs from= (the first row) and next= (the row after row), e.g. from=start next="step(row)", or rows= (an array of rows, e.g. rows=years)'],
    ['from=y0 next="step(row)" limit=201', 'limit must be a whole number from 1 to 200'],
    ['from=y0 next="step(row)" limit=2.5', 'limit must be a whole number from 1 to 200'],
    ['from=y0 next="step(row)" limit=years', 'limit needs a finite numeric constant proven within calc limits'],
    ['from=y0 next="step(row)" limit=5 every=6', 'every must be a whole number from 1 to limit'],
    ['from=y0 next="step(row)" limit=5 every=0', 'every must be a whole number from 1 to limit'],
    ['from=y0 next="step(row)" limit=5 until=""', 'until needs a calc expression over row, e.g. until="row.year >= years"'],
    ['from=y0 next="step(row)" limit=5 max=3', 'table accepts only from, next, rows, until, limit, every, format, sortBy, order and caption'],
    ['from=y0 next="step(row)" limit=5 format=nope', 'unknown format "nope" (use auto, int, fixed:N, plain or plain:N without digit grouping, compact or compact:N (1.2K) with N significant digits, percent:N for a fraction or pct:N for a number already in percent, with N from 0 to 15, or 1 to 15 for compact)'],
    ['from=y0 next="row.year" limit=5', 'table "Year by year": next: next must give a record { year, paid, balance }, like from; it gives a number'],
    ['from=row next="step(row)" limit=5', 'table "Year by year": from: "row" is the current row; from gives the first row, so it can\'t read row'],
    ['from=y0 next="step(row)" until="row.years > 2" limit=5', 'table "Year by year": until: "row" has no field "years"; did you mean "year"? It has year, paid, balance'],
  ])('reports %s at the table', (attrs, message) => {
    const r = render(TABLE(attrs));
    expect(r.messages.map(m => [m.line, m.message])).toEqual([[7, message]]);
    expect(dom(r.html).querySelector('.active-error')!.textContent).toBe(`⚠ ${message}`);
  });

  it.each([
    ['::col[Year]{value=row.yr}', 8, 'table "Year by year", column "Year": "row" has no field "yr"; did you mean "year"? It has year, paid, balance'],
    ['::col[Year]{value=row.year color=1}', 8, 'each column needs value= with a calc expression over row, and optionally format=, prefix=, suffix=, good= and bad='],
    ['::col[Year]', 8, 'each column needs value= with a calc expression over row, and optionally format=, prefix=, suffix=, good= and bad='],
    ['::col[]{value=row.year}', 8, 'each column needs a nonempty bracket header, e.g. ::col[Year]{value=row.year}'],
    ['::col[Year]{value=row.year format=bad}', 8, 'column "Year": unknown format "bad" (use auto, int, fixed:N, plain or plain:N without digit grouping, compact or compact:N (1.2K) with N significant digits, percent:N for a fraction or pct:N for a number already in percent, with N from 0 to 15, or 1 to 15 for compact)'],
    ['::bar[Year]{value=row.year}', 8, 'table children must be ::col[Header]{value=expression}'],
    ['Some text', 8, 'table children must be ::col[Header]{value=expression}'],
  ])('reports a bad column %s at its line', (cols, line, message) => {
    expect(messages(TABLE(undefined, cols))).toEqual([[line, 'error', message]]);
  });

  it('needs a title and 1 to 12 columns', () => {
    expect(messages(':::table{from=y0 next="step(row)" limit=5}\n::col[A]{value=1}\n:::\n')).toEqual([[7, 'error', 'table needs a nonempty bracket title, e.g. :::table[Year by year]']]);
    expect(messages(TABLE(undefined, ''))).toEqual([[7, 'error', 'table needs 1 to 12 columns']]);
    expect(messages(TABLE(undefined, Array.from({ length: 13 }, (_, i) => `::col[C${i}]{value=row.year}`).join('\n')))).toEqual([[7, 'error', 'table needs 1 to 12 columns']]);
    expect(messages(TABLE(undefined, Array.from({ length: 12 }, (_, i) => `::col[C${i}]{value=row.year}`).join('\n')))).toEqual([]);
  });

  it('counts each table by its capacity toward one document budget of generated cells', () => {
    // 200 rows × 10 columns = 2,000 cells each: two fill the budget, so a third doesn't fit.
    const big = TABLE('from=y0 next="step(row)" limit=200', Array.from({ length: 10 }, (_, i) => `::col[C${i}]{value=row.year}`).join('\n'));
    expect(MAX_TABLE_CELLS).toBe(4000);
    const r = render(`${big}\n${big}\n${big}`);
    expect(r.messages.map(m => [m.line, m.message])).toEqual([[33, 'document exceeds 4000 generated table cells in total (this table can show 2000)']]);
    // every= lowers the capacity: showing every 10th row, a table counts 21 rows × 10 columns.
    const sparse = big.replace('limit=200', 'limit=200 every=10');
    expect(render(`${big}\n${sparse}\n${sparse}\n${sparse}\n${sparse}\n${sparse}\n${sparse}\n${sparse}\n${sparse}\n${sparse}`).messages).toEqual([]);
    expect(render(`${big}\n${big}\n${sparse}`).messages.map(m => m.message)).toEqual(['document exceeds 4000 generated table cells in total (this table can show 210)']);
  });

  it('counts tables inside a hidden when, but evaluates nothing there', () => {
    const r = render(`::::when[years > 10]\n${TABLE('from=y0 next="step(row)" until="1/0 > 1" limit=10')}::::\n`);
    expect(r.messages).toEqual([]);
    expect(dom(r.html).querySelectorAll('tbody tr')).toHaveLength(0);
  });

  it('warns once when the document defines its own row, which the generator hides', () => {
    const md = CALC.replace('y0 =', 'row = 1\ny0 =') + '\n' + TABLE();
    expect(renderActive(md, { locale: 'en-US' }).messages.map(m => [m.line, m.severity, m.message])).toEqual([
      [8, 'warning', 'the document defines "row", but inside this table\'s next, until and values row is the current row (from still reads the document\'s row); rename the document\'s row to use it there'],
    ]);
  });

  it('keeps every header, expression and text as text through sanitizing', () => {
    const r = render(TABLE('from=y0 next="step(row)" until="row.year >= years" limit=3', '::col[<b>x</b> "q"]{value=row.year}'));
    const d = dom(r.html);
    expect(d.querySelector('b')).toBeNull();
    expect(d.querySelector('thead th')!.textContent).toBe('<b>x</b> "q"');
  });
});

describe('generated :::bars', () => {
  const BARS = (attrs = 'from=y0 next="step(row)" until="row.year >= years" limit=10', rows = '::bar[Year {{row.year}}]\n::segment[Paid]{value=row.paid color=1}\n::segment[Growth]{value="row.balance - row.paid" color=3}') => `:::bars[By year]{${attrs}}\n${rows}\n:::\n`;

  it('renders the rows of a written stacked chart, with a live label per row', () => {
    const r = render(BARS('direction=up from=y0 next="step(row)" until="row.year >= years" limit=10 every=2 format=int'));
    expect(r.messages).toEqual([]);
    const d = dom(r.html);
    const fig = d.querySelector<HTMLElement>('figure.active-bars')!;
    expect(fig.className).toBe('active-chart active-bars active-bars-stacked active-bars-up');
    expect(fig.dataset).toMatchObject({ activeBarStack: 'sum', activeRowLimit: '10', activeRowEvery: '2', activeRowLabel: '["Year ",{"expression":"row.year"}]', activeBarValues: '1000,0;1200,220;1300,362.0000000000002' });
    expect([...d.querySelectorAll('.active-bars-list > li')].map(li => li.textContent)).toEqual([
      'Year 0: Paid 1,000, Growth 0; total 1,000', 'Year 2: Paid 1,200, Growth 220; total 1,420', 'Year 3: Paid 1,300, Growth 362; total 1,662',
    ]);
    // Each row is drawn by the server, like a written chart's.
    expect(d.querySelectorAll('.active-bars-list rect')).toHaveLength(5);
    expect([...d.querySelectorAll<HTMLElement>('.active-bars-key li')].map(li => [li.dataset.activeSegment, li.dataset.activeColor])).toEqual([['row.paid', '1'], ['row.balance - row.paid', '3']]);
  });

  it('takes the format of a label after the block, not after a | in a text of the block (#866)', () => {
    const block = '{ s = "a|b"; if s == "a|b" then row.year else 0 }';
    const labels = (label: string) => {
      const r = render(BARS('from=y0 next="step(row)" until="row.year >= 1" limit=5', `::bar[Y {{ ${label} }}]{value=row.paid}`));
      expect(r.messages).toEqual([]);
      const d = dom(r.html);
      return [JSON.parse(d.querySelector<HTMLElement>('figure')!.dataset.activeRowLabel!), [...d.querySelectorAll('.active-chart-label')].map(el => el.textContent)];
    };
    expect(labels(`${block} | fixed:2`)).toEqual([['Y ', { expression: block, format: 'fixed:2' }], ['Y 0.00', 'Y 1.00']]);
    expect(labels(block)).toEqual([['Y ', { expression: block }], ['Y 0', 'Y 1']]);
    // A label that is a text takes no format, and this one has none.
    expect(labels('{ s = "a|b"; s }')).toEqual([['Y ', { expression: '{ s = "a|b"; s }' }], ['Y a|b', 'Y a|b']]);
  });

  it('renders plain generated bars from one ::bar line with value=', () => {
    const r = render(BARS(undefined, '::bar[Y{{row.year | int}} ({{row.paid | fixed:1}})]{value=row.balance color=4}'));
    expect(r.messages).toEqual([]);
    const d = dom(r.html);
    expect([...d.querySelectorAll('.active-bars-list > li')].map(li => li.textContent)).toEqual(['Y0 (1,000.0)1,000', 'Y1 (1,100.0)1,200', 'Y2 (1,200.0)1,420', 'Y3 (1,300.0)1,662']);
    expect(d.querySelector<HTMLElement>('figure')!.dataset).toMatchObject({ activeBar: 'row.balance', activeBarColor: '4' });
    expect(d.querySelectorAll('rect.active-chart-c4')).toHaveLength(4);
  });

  it('hides rows and segments with show= per row', () => {
    const d = dom(render(BARS(undefined, '::bar[Y{{row.year}}]{show="row.year != 1"}\n::segment[Paid]{value=row.paid}\n::segment[Growth]{value=1 show="row.year > 2"}')).html);
    expect([...d.querySelectorAll<HTMLElement>('.active-bars-list > li')].map(li => li.hidden ? 'hidden' : li.textContent)).toEqual([
      'Y0: Paid 1,000; total 1,000', 'hidden', 'Y2: Paid 1,200; total 1,200', 'Y3: Paid 1,300, Growth 1; total 1,301',
    ]);
  });

  it.each([
    [BARS(undefined, '::segment[Paid]{value=row.paid}'), 8, 'a generated bars chart starts with one ::bar[Label {{row.…}}] line: the template of every bar'],
    [BARS(undefined, ''), 7, 'a generated bars chart starts with one ::bar[Label {{row.…}}] line: the template of every bar'],
    [BARS(undefined, '::bar[A]{value=1}\n::bar[B]{value=2}'), 9, 'a generated bars chart has one ::bar line, the template of every bar; its rows come from from= and next=, or rows='],
    [BARS(undefined, '::bar[A]\n::bar[B]'), 9, 'a generated bars chart has one ::bar line, the template of every bar; its rows come from from= and next=, or rows='],
    [BARS(undefined, '::bar[A]{value=1}\n::slice[B]{value=1}'), 9, 'a generated bars chart has one ::bar line, optionally followed by ::segment lines'],
    [BARS(undefined, '::bar[A]{value=1}\n::segment[S]{value=1}'), 8, 'the ::bar line has value= and ::segment lines; give one or the other'],
    [BARS(undefined, '::bar[A]{color=2}\n::segment[S]{value=1}'), 8, 'the ::bar line has segments, so it takes only show=; values and colors go on its ::segment lines'],
    [BARS(undefined, '::bar[A]'), 8, 'the ::bar line needs value= with a calc expression over row, and optionally color= and show='],
    [BARS(undefined, '::bar[]{value=1}'), 8, 'the ::bar line needs a nonempty bracket label, e.g. ::bar[Year {{row.year}}]'],
    [BARS(undefined, '::bar[Y {{row.year}]{value=1}'), 8, 'unclosed {{ in the bar label'],
    [BARS(undefined, '::bar[{{a}}{{b}}{{c}}{{d}}{{e}}]{value=1}'), 8, 'a bar label can have at most 4 {{…}} placeholders'],
    [BARS(undefined, '::bar[Y {{row.year | bad}}]{value=1}'), 8, 'in {{row.year | bad}}: unknown format "bad" (use auto, int, fixed:N, plain or plain:N without digit grouping, compact or compact:N (1.2K) with N significant digits, percent:N for a fraction or pct:N for a number already in percent, with N from 0 to 15, or 1 to 15 for compact)'],
    [BARS(undefined, '::bar[Y {{row.yr}}]{value=1}'), 8, 'bars "By year", label: "row" has no field "yr"; did you mean "year"? It has year, paid, balance'],
    [BARS(undefined, '::bar[Y]{value=row.yr}'), 8, 'bars "By year", value: "row" has no field "yr"; did you mean "year"? It has year, paid, balance'],
    [BARS(undefined, '::bar[Y]{value=1 show=row.yr}'), 8, 'bars "By year", show: "row" has no field "yr"; did you mean "year"? It has year, paid, balance'],
    [BARS(undefined, '::bar[Y]\n::segment[A]{value=1}\n::segment[B]{value=row.yr}'), 10, 'bars "By year", segment "B": "row" has no field "yr"; did you mean "year"? It has year, paid, balance'],
    [BARS(undefined, '::bar[Y]\n::segment[A]{value=1}\n::segment[B]{value=1 show=row.yr}'), 10, 'bars "By year", show: "row" has no field "yr"; did you mean "year"? It has year, paid, balance'],
    [BARS(undefined, '::bar[Y]\n::segment[A]{value=1}\n::segment[A]{value=1}'), 10, 'segment "A" appears twice; the segments of a bar need different labels'],
    [BARS(undefined, '::bar[Y]\n::segment[A]{value=1 color=9}'), 9, 'segment color must be a whole number from 1 to 8'],
    [BARS(undefined, `::bar[Y]\n${Array.from({ length: 9 }, (_, i) => `::segment[S${i}]{value=1}`).join('\n')}`), 17, 'a bar has at most 8 segments'],
    [BARS('from=y0 next="step(row)" limit=5 stack=sum', '::bar[Y]{value=1}'), 7, 'stack needs stacked bars: ::segment lines after the ::bar line'],
    [BARS('from=y0 next="step(row)" limit=5 labels=total', '::bar[Y]{value=1}'), 7, 'labels=total needs stacked bars (::segment lines); a plain bar shows its value with labels=value'],
    [BARS('from=y0 next="step(row)" limit=5 stack=percent max=5'), 7, 'max has no effect with stack=percent: every bar fills the scale'],
    [BARS('from=y0 next="step(row)" limit=5 label=row.year'), 7, 'a generated bars chart accepts only from, next, rows, until, limit, every, labels, format, max, direction and stack'],
    [BARS('from=y0 limit=5'), 7, 'a generated bars chart needs from= (the first row) and next= (the row after row), e.g. from=start next="step(row)", or rows= (an array of rows, e.g. rows=years)'],
    [BARS('from=y0 next="step(row)"'), 7, 'a generated bars chart needs limit=, the most rows it may make (a whole number from 1 to 200)'],
  ])('reports a bad generated chart at the line that causes it (%#)', (body, line, message) => {
    expect(messages(body).map(([l, , m]) => [l, m])).toEqual([[line, message]]);
  });

  it('reports a value error at its segment line with the row, and draws nothing', () => {
    const r = render(BARS('from=y0 next="step(row)" until="row.year >= years" limit=10 stack=percent', '::bar[Y{{row.year}}]\n::segment[A]{value="row.year - 1"}\n::segment[B]{value=1}'));
    expect(r.messages.map(m => [m.line, m.message])).toEqual([[9, 'bars "By year", segment "A" (row 1): stack=percent needs values of 0 or more (got -1)']]);
    expect(dom(r.html).querySelector('rect')).toBeNull();
  });

  it('shares the document budget of bars and segments with written charts', () => {
    // 200 rows × 8 segments = 1,600; a written chart of 24 bars fits, a second generated chart doesn't.
    const big = BARS('from=y0 next="step(row)" limit=200', `::bar[Y]\n${Array.from({ length: 8 }, (_, i) => `::segment[S${i}]{value=1}`).join('\n')}`);
    const written = `:::bars[W]\n${Array.from({ length: 24 }, (_, i) => `::bar[B${i}]{value=1}`).join('\n')}\n:::\n`;
    expect(render(`${big}\n${written}`).messages).toEqual([]);
    expect(render(`${big}\n${big}`).messages.map(m => m.message)).toEqual(['document exceeds 2000 bars and segments in total (this generated chart can show 1600)']);
  });
});

describe('examples/loan-schedule.md', () => {
  it('stops with the year the loan is paid off, extra payments or not', async () => {
    const { readFileSync } = await import('node:fs');
    const { createSession, parse } = await import('@vchernoy/calc');
    const md = readFileSync(`${process.cwd()}/examples/loan-schedule.md`, 'utf8');
    const calc = /```calc\n([\s\S]*?)\n```/.exec(md)![1]!;
    const s = createSession(parse([{ id: 'c', text: calc }]));
    const rows = s.compileRows({ from: 'yearAfter(loan)', next: 'yearAfter(row)', until: 'row.balance <= 0', cells: ['row.year', 'row.paid', 'row.interest', 'row.balance'] });
    expect(rows.problems).toEqual([]);
    for (const [amount, rate, years, extra] of [[250000, 5.5, 25, 0], [250000, 5.5, 25, 500], [1000, 0.1, 1, 0], [5000000, 30, 40, 0], [5000000, 30, 40, 20000], [100000, 4, 30, 2000]] as const) {
      for (const [k, v] of Object.entries({ amount, rate, years, extra })) expect(s.set(k, v)).toBeUndefined();
      const r = rows.evaluate(40);
      const label = JSON.stringify({ amount, rate, years, extra });
      expect(r.end, label).toEqual({ kind: 'until' });
      const cells = r.cells.map(row => row.map(c => (c as { value: number }).value));
      // One row per year of payments, the last one paid off exactly; the closed-form count of payments agrees.
      const payments = (s.get('payments') as { value: number }).value;
      expect(r.count, label).toBe(Math.ceil(payments / 12));
      expect(cells.at(-1)![3], label).toBe(0);
      expect(cells.slice(0, -1).every(row => row[3]! > 0), label).toBe(true);
      expect(cells.map(row => row[0])).toEqual(cells.map((_, i) => i + 1));
      // Everything paid, less the interest, is the loan.
      const principal = cells.reduce((sum, row) => sum + row[1]! - row[2]!, 0);
      expect(Math.abs(principal - amount) / amount, label).toBeLessThan(1e-9);
      if (extra === 0) expect(r.count, label).toBe(years);
      // The page shows the same rows from one scan of the term (rows=schedule), cells and end included.
      const viaScan = s.compileRows({ rows: 'schedule', until: 'row.balance <= 0', cells: ['row.year', 'row.paid', 'row.interest', 'row.balance'] });
      expect(viaScan.problems).toEqual([]);
      expect(viaScan.evaluate(40), label).toEqual(r);
    }
  });

  it('renders the table and the chart from rows=schedule with no messages', async () => {
    const { readFileSync } = await import('node:fs');
    const md = readFileSync(`${process.cwd()}/examples/loan-schedule.md`, 'utf8');
    const { html, messages } = renderActive(md, { locale: 'en-US' });
    expect(messages).toEqual([]);
    expect(html.match(/data-active-row-rows="schedule"/g)).toHaveLength(2);
    const d = document.createElement('div');
    d.innerHTML = html;
    expect(d.querySelectorAll('.active-table tbody tr')).toHaveLength(25);
    expect(d.querySelectorAll('.active-bars-list > li')).toHaveLength(25);
  });
});

describe('sortBy on generated tables', () => {
  it('sorts whole rows by one numeric key, with stable ties and no changes to the source', () => {
    const calc = CALC.replace('input years', 'fn marketValue(r) r.price * r.shares\npositions = [{id: 1, price: 1, shares: 4}, {id: 2, price: 2, shares: 1}, {id: 3, price: 1, shares: 2}]\ninput years');
    const table = (attrs: string) => TABLE('rows=positions limit=4 ' + attrs, '::col[ID]{value=row.id}\n::col[Shares]{value=row.shares}');
    const r = renderActive([calc, table('sortBy="marketValue(row)"'), table('sortBy="row.price * row.shares" order=desc'), table('')].join('\n'));
    expect(r.messages).toEqual([]);
    const boxes = [...dom(r.html).querySelectorAll<HTMLElement>('.active-table')];
    expect(boxes[0]!.dataset.activeSortBy).toBe('marketValue(row)');
    expect(boxes[0]!.dataset.activeOrder).toBe('asc');
    expect(boxes.map(box => [...box.querySelectorAll('tbody tr')].map(tr => tr.textContent))).toEqual([
      ['21', '32', '14'], ['14', '21', '32'], ['14', '21', '32'],
    ]);
  });

  it('samples before sorting, keeping the last shown row and skipping unshown invalid keys', () => {
    const r = render(TABLE('from=y0 next="step(row)" until="row.year >= years" limit=10 every=2 sortBy="1 / (row.year - 1)" order=asc'));
    expect(r.messages).toEqual([]);
    expect([...dom(r.html).querySelectorAll('tbody th')].map(h => h.textContent)).toEqual(['0', '3', '2']);
  });

  it('reports source row numbers and leaves the table unsorted on key failure', () => {
    const body = TABLE('from=y0 next="step(row)" limit=4 every=2 sortBy="1 / (row.year - 2)"');
    expect(messages(body)).toEqual([[7, 'error', 'table "Year by year", sortBy (row 3): division by zero']]);
    const box = dom(render(body).html);
    expect(box.querySelector('.active-chart-status')!.textContent).toBe('⚠ sortBy, row 3: division by zero');
    expect([...box.querySelectorAll('tbody th')].map(h => h.textContent)).toEqual(['0', '2', '3']);
  });

  it.each(['order=asc', 'sortBy=""', 'sortBy=row.year order=up', 'sortBy=row', 'sortBy=row.unknown'])('rejects invalid attributes %s on the table', attrs => {
    expect(messages(TABLE('from=y0 next="step(row)" limit=5 ' + attrs))).toEqual([[7, 'error', expect.stringMatching(/sortBy|order/)]]);
  });

  it('checks quiz dependencies that appear only in the key', () => {
    const calc = CALC.replace('input years', 'input extra = [3, 2]\ninput years');
    const table = TABLE('from=y0 next="step(row)" limit=3 sortBy="row.year * sum(extra)"');
    const r = renderActive([calc, '::::question{type=number}', table, ':answer[1]', '::::', '', '::quiz-submit[Check]'].join('\n'), { quizManifest: true });
    expect(r.messages.map(m => m.message)).toEqual([`quiz question: quizzes can't read the array input "extra" yet`]);
  });

  it('counts one hidden key per shown row against the document budget', () => {
    const big = TABLE('from=y0 next="step(row)" limit=200 sortBy=row.year', Array.from({ length: 10 }, (_, i) => `::col[C${i}]{value=row.year}`).join('\n'));
    expect(render(`${big}\n${big}`).messages.map(m => m.message)).toEqual(['document exceeds 4000 generated table cells in total (this table can show 2200)']);
  });
});
