import { DEFAULT_LIMITS } from '@vchernoy/calc';
import { renderActive } from '@vchernoy/remark-active';
import { JSDOM } from 'jsdom';
import { expect, it } from 'vitest';

/** Live values in chart titles and labels (#240): :value and non-constant {{…}} render the current value as a live span. */

const calc = '```calc\ninput years = 25 in 1..40\nk = 3\ny0 = { year: 0, balance: 100 }\n```\n\n';

function render(md: string) {
  const result = renderActive(calc + md, { locale: 'en-US' });
  const doc = new JSDOM(result.html).window.document;
  const messages = result.messages.map(m => ({ line: m.line, column: m.column, message: m.message, severity: m.severity }));
  return { html: result.html, doc, messages };
}

const live = (doc: Document, selector: string) => [...doc.querySelectorAll(`${selector} .active-value`)].map(el => [(el as HTMLElement).dataset.activeValue, (el as HTMLElement).dataset.activeFormat ?? null, el.textContent]);

it('renders :value and {{…}} in a pie title and slice label, and names the graphic with the current title', () => {
  const { doc, messages } = render(':::pie[Pie :value[years]{format=fixed:1}]\n::slice[Stocks {{years * 2 | int}} at {{k}}]{value=years}\n::slice[Bonds]{value=10}\n:::\n');
  expect(messages).toEqual([]);
  expect(doc.querySelector('figcaption')!.textContent).toBe('Pie 25.0');
  expect(live(doc, 'figcaption')).toEqual([['years', 'fixed:1', '25.0']]);
  expect(doc.querySelector('.active-pie-graphic')!.getAttribute('aria-label')).toBe('Pie chart: Pie 25.0');
  // The constant stays text; only the live value is a span.
  expect(doc.querySelector('.active-chart-legend .active-chart-label')!.innerHTML).toBe('Stocks <span class="active-value" data-active-value="years * 2" data-active-format="int">50</span> at 3');
});

it('renders live values in a bar chart title and bar label, which is the list\'s text', () => {
  const { doc, messages } = render(':::bars[Title :value[years] here]\n::bar[Label :value[years] years]{value=years}\n:::\n');
  expect(messages).toEqual([]);
  expect(doc.querySelector('.active-bars-list')!.getAttribute('aria-label')).toBe('Bar chart: Title 25 here');
  expect(doc.querySelector('.active-bars-list > li')!.textContent).toBe('Label 25 years25');
  expect(live(doc, '.active-bars-list .active-chart-label')).toEqual([['years', null, '25']]);
});

it('renders a live segment label in the legend and in each bar\'s text, and compares segments by their source', () => {
  const md = ':::bars[Money]\n::bar[A]\n::segment[Saved {{years}}]{value=1}\n::segment[Growth]{value=2}\n::bar[B]\n::segment[Saved {{years}}]{value=3}\n::segment[Growth]{value=4}\n:::\n';
  const { doc, messages } = render(md);
  expect(messages).toEqual([]);
  expect([...doc.querySelectorAll('.active-bars-list > li')].map(li => li.textContent)).toEqual(['A: Saved 25 1, Growth 2; total 3', 'B: Saved 25 3, Growth 4; total 7']);
  expect(live(doc, '.active-bars-key')).toEqual([['years', null, '25']]);
  const other = render(md.replace('::segment[Saved {{years}}]{value=3}', '::segment[Saved {{years + 0}}]{value=3}'));
  expect(other.messages[0]?.message).toContain('must have the same segments');
});

it('renders a live line chart title and series label in the legend, the table caption and headers', () => {
  const { doc, messages } = render(':::line[After :value[years] years]{from=y0 next="row with { year: row.year + 1 }" until="row.year >= 1" limit=5}\n::series[Balance at {{years | int}}]{value=row.balance}\n:::\n');
  expect(messages).toEqual([]);
  expect([...doc.querySelectorAll('figcaption, caption')].map(el => el.textContent)).toEqual(['After 25 years', 'After 25 years']);
  expect([...doc.querySelectorAll('thead th')].map(el => el.textContent)).toEqual(['Row', 'Balance at 25']);
  expect(live(doc, '.active-line-key')).toEqual([['years', 'int', '25']]);
  expect(live(doc, 'thead')).toEqual([['years', 'int', '25']]);
});

it('keeps a label without live values exactly as before, constants included', () => {
  const { html, messages } = render(':::pie[Pie {{k * 2}}]\n::slice[Slice {{k}}]{value=1}\n:::\n');
  expect(messages).toEqual([]);
  expect(html).toContain('<figcaption class="active-chart-title">Pie 6</figcaption>');
  expect(html).toContain('<span class="active-chart-label">Slice 3</span>');
  expect(html).not.toContain('active-value');
});

it('shows ⚠ for a failing label value, with a diagnostic at it', () => {
  const { doc, messages } = render(':::pie[Pie]\n::slice[Slice :value[years / 0]]{value=1}\n:::\n');
  expect(messages).toEqual([{ line: 8, column: 15, message: 'chart label: years / 0: division by zero', severity: 'error' }]);
  const value = doc.querySelector('.active-chart-label .active-value')!;
  expect(value.textContent).toBe('⚠ division by zero');
  expect(value.classList.contains('active-error')).toBe(true);
});

it('reports a :value that cannot compile, or has attributes other than format, in place', () => {
  const { doc, messages } = render(':::bars[Costs :value[nope] and :value[years]{good="years > 1"}]\n::bar[A]{value=1}\n:::\n');
  expect(messages.map(m => [m.line, m.column, m.message])).toEqual([
    [7, 15, expect.stringContaining('chart label: unknown name "nope"')],
    [7, 32, 'chart label: a :value in a chart label accepts only format'],
  ]);
  expect([...doc.querySelectorAll('figcaption .active-error')].map(el => el.textContent)).toEqual([expect.stringContaining('⚠ unknown name "nope"'), '⚠ a :value in a chart label accepts only format']);
  expect(doc.querySelector('figcaption [data-active-value]')).toBeNull();
});

it('reports a bad {{…}} in a label with live values at the label, and keeps its source', () => {
  const { doc, messages } = render(':::pie[Pie :value[years] {{nope}}]\n::slice[A]{value=1}\n:::\n');
  expect(messages).toEqual([{ line: 7, column: 7, message: expect.stringContaining('chart label: unknown name "nope"'), severity: 'error' }]);
  expect(doc.querySelector('figcaption')!.textContent).toBe('Pie :value[years] {{nope}}');
});

it('still warns about a control inside a label with live values', () => {
  const { messages } = render(':::bars[Title :value[years] :slider[years]]\n::bar[A]{value=1}\n:::\n');
  expect(messages).toEqual([{ line: 7, column: 29, message: expect.stringContaining(':slider does not run inside a label'), severity: 'warning' }]);
});

it('keeps label text as text, never HTML', () => {
  const { doc, messages } = render(':::bars[<img src=x onerror=alert(1)> **b** :value[years]]\n::bar[A]{value=1}\n:::\n');
  expect(messages).toEqual([]);
  expect(doc.querySelector('figcaption')!.textContent).toBe('<img src=x onerror=alert(1)> **b** 25');
  expect(doc.querySelector('figure img, figure strong')).toBeNull();
});

it('counts chart label values toward the 256 label expressions of a document', () => {
  const pie = (i: number) => `:::pie[P${i} :value[years] {{years}}]\n::slice[A]{value=1}\n:::\n`;
  expect(render(Array.from({ length: 128 }, (_, i) => pie(i)).join('\n')).messages).toEqual([]);
  const over = render(Array.from({ length: 128 }, (_, i) => pie(i)).join('\n') + '\n::edit[{{k}}]{input=years}\n');
  expect(over.messages).toEqual([expect.objectContaining({ message: expect.stringContaining('256 label expressions') })]);
});

it('renders an empty live value inside a hidden branch, with no diagnostics', () => {
  const { doc, messages } = render('::::when[years > 30]\n:::pie[:value[years / 0]]\n::slice[A]{value=1}\n:::\n::::\n');
  expect(messages).toEqual([]);
  expect(doc.querySelector('figcaption .active-value')!.textContent).toBe('');
});

it('keeps option and control labels constant: a :value in them still warns', () => {
  const { messages } = render(':::radio[Pick]{input=years}\n::option[Ten :value[years]]{value=10}\n::option[Twenty-five]{value=25}\n:::\n\n::edit[Years :value[years]]{input=years}\n');
  expect(messages.map(m => [m.line, m.column, m.message])).toEqual([
    [8, 14, expect.stringContaining(':value does not run inside a label')],
    [12, 14, expect.stringContaining(':value does not run inside a label')],
  ]);
});

// #392 follow-ups.

it('charges and reports a repeated stacked segment label once, for the legend, not once per bar', () => {
  const bar = (b: number) => `::bar[B${b}]\n::segment[Saved {{years}}]{value=1}\n::segment[Growth :value[years / 0]]{value=2}\n`;
  const stacked = `:::bars[Money]\n${Array.from({ length: 24 }, (_, b) => bar(b)).join('')}:::\n`;
  const { doc, messages } = render(stacked);
  // The failing value is reported once, at bar 0's segment.
  expect(messages).toEqual([{ line: 10, column: 18, message: 'chart label: years / 0: division by zero', severity: 'error' }]);
  expect(doc.querySelectorAll('.active-bars-list > li').length).toBe(24);
  // The chart uses 2 of the 256 label expressions, so 127 pies of 2 each still fit.
  const pie = (i: number) => `:::pie[P${i} :value[years] {{years}}]\n::slice[A]{value=1}\n:::\n`;
  const many = render(stacked + '\n' + Array.from({ length: 127 }, (_, i) => pie(i)).join('\n'));
  expect(many.messages.filter(m => m.message.includes('256 label expressions'))).toEqual([]);
  const over = render(stacked + '\n' + Array.from({ length: 127 }, (_, i) => pie(i)).join('\n') + '\n::edit[{{k}}]{input=years}\n');
  expect(over.messages.filter(m => m.message.includes('256 label expressions')).length).toBe(1);
});

it('still requires later bars to repeat the segment labels, by source', () => {
  const md = ':::bars[Money]\n::bar[A]\n::segment[Saved {{years}}]{value=1}\n::bar[B]\n::segment[Saved {{ years }}]{value=3}\n:::\n';
  expect(render(md).messages).toEqual([{ line: 11, column: 1, message: 'bar "B" must have the same segments as bar "A", in the same order (Saved {{years}}), so the chart has one legend', severity: 'error' }]);
});

it('reports compile errors in a hidden branch\'s chart labels, for :value as for {{…}}', () => {
  const { doc, messages } = render('::::when[years > 30]\n:::pie[Pie :value[nope] {{years}}]\n::slice[A {{nope2}} {{years}}]{value=1}\n:::\n::::\n');
  expect(messages.map(m => [m.line, m.column, m.message])).toEqual([
    [8, 12, expect.stringContaining('chart label: unknown name "nope"')],
    [9, 1, expect.stringContaining('chart label: unknown name "nope2"')],
  ]);
  // A value that compiles still renders empty until the branch is shown.
  expect(doc.querySelector('figcaption .active-value')!.textContent).toBe('');
});

it('names a live label by its source in messages, not by its current text', () => {
  const pie = render(':::pie[Pie]\n::slice[A :value[years / 0]]{value=nope}\n:::\n');
  expect(pie.messages.map(m => m.message)).toEqual([
    'chart label: years / 0: division by zero',
    expect.stringMatching(/^slice "A :value\[years \/ 0\]": unknown name "nope"/),
  ]);
  const line = render(':::line[After {{years}}]{from=y0 next="row with { year: row.year + 1 }" until="row.year >= 1" limit=5}\n::series[S {{years}}]{value=row.nope}\n:::\n');
  expect(line.messages.map(m => m.message)).toEqual([expect.stringMatching(/^line "After \{\{years\}\}", series "S \{\{years\}\}": /)]);
  const segments = render(':::bars[Money]\n::bar[A {{years}}]\n::segment[S {{years}}]{value=1}\n::segment[S {{years}}]{value=2}\n:::\n');
  expect(segments.messages.map(m => m.message)).toEqual(['segment "S {{years}}" appears twice in bar "A {{years}}"; the segments of a bar need different labels']);
});

it('accepts a live label and a constant one that currently read the same: labels are compared by source', () => {
  const { doc, messages } = render(':::line[L]{from=y0 next="row with { year: row.year + 1 }" until="row.year >= 1" limit=5}\n::series[S {{years}}]{value=row.balance}\n::series[S 25]{value=row.balance}\n:::\n');
  expect(messages).toEqual([]);
  expect([...doc.querySelectorAll('thead th')].map(el => el.textContent)).toEqual(['Row', 'S 25', 'S 25']);
});


it.each(['segments', 'series'])('keeps a failed live %s label in the same source identity as a successful label', kind => {
  const padded = ' '.repeat(100) + 'S {{years}}';
  const chart = kind === 'segments'
    ? ':::bars[Money]\n::bar[A]\n::segment[S {{years}}]{value=1}\n::segment[' + padded + ']{value=2}\n:::\n'
    : ':::line[L]{from=y0 next="row with { year: row.year + 1 }" until="row.year >= 1" limit=5}\n::series[S {{years}}]{value=row.balance}\n::series[' + padded + ']{value=row.balance}\n:::\n';
  const result = renderActive(calc + chart, { limits: { ...DEFAULT_LIMITS, maxSourceLength: 96 }, locale: 'en-US' });
  expect(result.messages).toContainEqual(expect.objectContaining({ message: 'chart label: label exceeds the source limit', line: kind === 'segments' ? 10 : 9, column: 1 }));
  expect(result.messages.some(m => m.message.includes('S {{years}}') && m.message.includes('appears twice'))).toBe(true);
});

it.each([
  [':::bars[T]\n::bar[A LABEL]{value=years}\n:::\n', '.active-chart-label'],
  [':::bars[T]\n::bar[A]\n::segment[S LABEL]{value=years}\n:::\n', '.active-chart-label'],
  [':::pie[T]\n::slice[A LABEL]{value=years}\n:::\n', '.active-chart-label'],
  [':::pie[T LABEL]\n::slice[A]{value=years}\n:::\n', 'figcaption'],
  [':::line[L]{from=y0 next="row with { year: row.year + 1 }" until="row.year >= 1" limit=5}\n::series[S LABEL]{value=row.balance}\n:::\n', 'thead th'],
])('gives the browser the format after the block, not after a | in a text of the block (#866): %s', (chart, selector) => {
  const block = '{ s = "a|b"; if s == "a|b" then years else 0 }';
  const formatted = render(chart.replace('LABEL', `{{ ${block} | fixed:2 }}`));
  expect(formatted.messages).toEqual([]);
  expect(live(formatted.doc, selector)).toEqual([[block, 'fixed:2', '25.00']]);
  const plain = render(chart.replace('LABEL', `{{ ${block} }}`));
  expect(plain.messages).toEqual([]);
  expect(live(plain.doc, selector)).toEqual([[block, null, '25']]);
});
