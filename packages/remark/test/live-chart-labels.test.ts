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
