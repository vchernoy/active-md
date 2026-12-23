import { renderActive } from '@vchernoy/remark-active';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { STRING_OUTPUT_LIMIT, StringOutput, barsCells, barsLabelCells, generatedBars, labelText } from '../src/generator.js';

/** Calc strings in chart titles and item labels, and constant strings in control labels (#605). */

const HOSTILE = '<img src=x onerror="run()"> **b** $x$ {{1}} & \r\n\u0000 مرحبا';
const SHOWN = HOSTILE.replace('\r\n', '\n').replace('\u0000', '\ufffd');

// The calc block is lines 1–9, so a document's first directive is on line 11.
const calc = `\`\`\`calc
input n = 0 in 0..1
input fund = "VOO" in ["VOO", "SPY"]
name = "VTI"
hostile = ${JSON.stringify(HOSTILE)}
plans = [{label: "Basic", v: 2}, {label: hostile, v: 3}]
live = plans[n].label
kinds = for p in plans do { label: p.label, v: p.v, on: p.v == 2 }
\`\`\`

`;
const render = (body: string, before = calc) => {
  const result = renderActive(before + body, { locale: 'en-US' });
  return { doc: new JSDOM(result.html).window.document, messages: result.messages.map(m => [m.line, m.column, m.severity, m.message]) };
};
const texts = (doc: Document, selector: string) => [...doc.querySelectorAll(selector)].map(el => el.textContent);
const span = (expression: string, text: string) => `<span class="active-value" dir="auto" data-active-value="${expression}">${text}</span>`;

describe('strings in written charts', () => {
  it('prints a string in a slice label, a bar label and a title, as :value and as a placeholder', () => {
    const { doc, messages } = render(`:::pie[Fund {{fund}}]
::slice[US ({{name}})]{value=1}
::slice[:value[live] plan]{value=2}
:::

:::bars[Costs of :value[name]]
::bar[{{name}}]{value=1}
::bar[{{live}} {{n}}]{value=2}
:::
`);
    expect(messages).toEqual([]);
    expect(texts(doc, 'figcaption')).toEqual(['Fund VOO', 'Costs of VTI']);
    expect(texts(doc, '.active-pie .active-chart-label')).toEqual(['US (VTI)', 'Basic plan']);
    expect(texts(doc, '.active-bars .active-chart-label')).toEqual(['VTI', 'Basic 0']);
    // The names for assistive technology hold the same text.
    expect(doc.querySelector('.active-pie-graphic')!.getAttribute('aria-label')).toBe('Pie chart: Fund VOO');
    expect(doc.querySelector('.active-bars-list')!.getAttribute('aria-label')).toBe('Bar chart: Costs of VTI');
    // A constant string is isolated text too, as in :value.
    expect(doc.querySelector('.active-pie .active-chart-label')!.innerHTML).toBe(`US (${span('name', 'VTI')})`);
  });

  it('names stacked segments and line series by their strings, in the legend, the bars and the data table', () => {
    const { doc, messages } = render(`:::bars[Money]
::bar[A]
::segment[{{name}}]{value=1}
::segment[Rest]{value=2}
::bar[{{live}}]
::segment[{{name}}]{value=3}
::segment[Rest]{value=4}
:::

:::line[After {{live}}]{rows=plans limit=2}
::series[{{name}} total]{value=row.v}
:::
`);
    expect(messages).toEqual([]);
    expect(texts(doc, '.active-bars-list > li')).toEqual(['A: VTI 1, Rest 2; total 3', 'Basic: VTI 3, Rest 4; total 7']);
    expect(texts(doc, '.active-bars-key .active-chart-label')).toEqual(['VTI', 'Rest']);
    expect(texts(doc, '.active-line figcaption, .active-line caption')).toEqual(['After Basic', 'After Basic']);
    expect(texts(doc, '.active-line-key .active-chart-label')).toEqual(['VTI total']);
    expect(texts(doc, 'thead th')).toEqual(['Row', 'VTI total']);
  });

  it('keeps hostile text as text in every place a label reaches', () => {
    const { doc, messages } = render(`:::pie[{{hostile}}]
::slice[:value[hostile]]{value=1}
:::

:::bars[T]
::bar[{{hostile}}]
::segment[{{hostile}}]{value=1}
:::

:::line[{{hostile}}]{rows=plans limit=2}
::series[{{hostile}}]{value=row.v}
:::

:::bars[{{hostile}}]{rows=plans limit=2}
::bar[{{row.label}}]{value=row.v}
:::
`);
    expect(messages).toEqual([]);
    expect(doc.querySelector('img, .katex, figure strong')).toBeNull();
    expect(texts(doc, 'figcaption')).toEqual([SHOWN, 'T', SHOWN, SHOWN]);
    expect(doc.querySelector('.active-pie-graphic')!.getAttribute('aria-label')).toBe(`Pie chart: ${SHOWN}`);
    expect(texts(doc, '.active-pie .active-chart-label')).toEqual([SHOWN]);
    expect(texts(doc, '.active-bars-stacked .active-bars-list > li')).toEqual([`${SHOWN}: ${SHOWN} 1; total 1`]);
    expect(texts(doc, 'caption')).toEqual([SHOWN]);
    expect(texts(doc, 'thead th')).toEqual(['Row', SHOWN]);
    expect(texts(doc, '.active-bars:not(.active-bars-stacked) .active-bars-list .active-chart-label')).toEqual(['Basic', SHOWN]);
  });

  it('refuses a numeric format on a string, at the label or at the :value', () => {
    const slice = render(':::pie[P]\n::slice[A {{name | int}}]{value=1}\n:::\n');
    expect(slice.messages).toEqual([[12, 1, 'error', 'chart label: format requires a number']]);
    expect(texts(slice.doc, '.active-chart-label')).toEqual(['A {{name | int}}']);
    const title = render(':::pie[P :value[live]{format=int}]\n::slice[A]{value=1}\n:::\n');
    expect(title.messages).toEqual([[11, 10, 'error', 'chart label: format requires a number']]);
    expect(texts(title.doc, 'figcaption')).toEqual(['P ⚠ format requires a number']);
    expect(title.doc.querySelector('figcaption [data-active-value]')).toBeNull();
    // Reported in a hidden branch too, since it does not depend on a value.
    const hidden = render('::::when[n > 0]\n:::bars[B]\n::bar[{{live | fixed:2}}]{value=1}\n:::\n::::\n');
    expect(hidden.messages).toEqual([[13, 1, 'error', 'chart label: format requires a number']]);
  });

  it('still refuses arithmetic on a string, and reports a string that fails to evaluate in place', () => {
    expect(render(':::pie[P]\n::slice[{{name + 1}}]{value=1}\n:::\n').messages).toEqual([[12, 1, 'error', expect.stringContaining('a number is needed here; this is a string')]]);
    const failing = render(':::pie[P]\n::slice[{{plans[n + 5].label}}]{value=1}\n:::\n');
    expect(failing.messages).toEqual([[12, 1, 'error', expect.stringMatching(/^chart label: plans\[n \+ 5\]\.label: index/)]]);
    expect(failing.doc.querySelector('.active-chart-label .active-value')!.className).toBe('active-value active-error');
  });

  it('keeps the label of an item hidden by show=, and leaves a hidden branch empty', () => {
    const { doc, messages } = render(':::pie[P]\n::slice[{{live}}]{value=1 show="n > 0"}\n::slice[B]{value=1}\n:::\n\n::::when[n > 0]\n:::bars[{{live}}]\n::bar[{{name}}]{value=1}\n:::\n::::\n');
    expect(messages).toEqual([]);
    expect(doc.querySelector('.active-pie li[hidden] .active-chart-label')!.textContent).toBe('Basic');
    expect(texts(doc, '.active-bars figcaption, .active-bars .active-chart-label')).toEqual(['', '']);
    expect(doc.querySelector('.active-bars [dir]')).toBeNull();
  });
});

describe('strings in the label of generated bars', () => {
  it('prints a string of each row, beside numbers and formats, for plain and stacked bars', () => {
    const { doc, messages } = render(`:::bars[Plans of {{name}}]{rows=kinds limit=2}
::bar[{{row.label}}: {{row.v | fixed:1}}]{value=row.v show=row.on}
:::

:::bars[Stacked]{rows=plans limit=2}
::bar[{{row.label}}]
::segment[{{name}}]{value=row.v}
:::
`);
    expect(messages).toEqual([]);
    expect(texts(doc, '.active-bars:not(.active-bars-stacked) .active-chart-label')).toEqual(['Basic: 2.0', `${SHOWN}: 3.0`]);
    expect([...doc.querySelectorAll<HTMLElement>('.active-bars:not(.active-bars-stacked) li')].map(li => li.hidden)).toEqual([false, true]);
    expect(doc.querySelector('.active-bars-list .active-chart-label')!.innerHTML).toBe('<span dir="auto">Basic</span>: 2.0');
    expect(texts(doc, '.active-bars-stacked .active-bars-list > li')).toEqual(['Basic: VTI 2; total 2', `${SHOWN}: VTI 3; total 3`]);
    expect(texts(doc, '.active-bars-stacked .active-bars-key .active-chart-label')).toEqual(['VTI']);
  });

  it('refuses a format on a string and a string value, at their lines', () => {
    const bars = (bar: string) => render(`:::bars[T]{rows=plans limit=2}\n${bar}\n:::\n`).messages;
    expect(bars('::bar[{{row.v}} {{row.label | int}}]{value=row.v}')).toEqual([[12, 1, 'error', 'bars "T", label: format requires a number']]);
    expect(bars('::bar[{{row.label}}]{value=row.label}')).toEqual([[12, 1, 'error', expect.stringMatching(/^bars "T", value: a number is needed here/)]]);
    expect(bars('::bar[{{row.label}}]{value=row.v show=row.label}')).toEqual([[12, 1, 'error', expect.stringMatching(/^bars "T", show: a number is needed here/)]]);
    // A value's problem is still named before the label's.
    expect(bars('::bar[{{row.nope}}]{value=row.none}')).toEqual([[12, 1, 'error', expect.stringMatching(/^bars "T", value: .*none/)]]);
    expect(bars('::bar[{{row.nope}}]{value=row.v}')).toEqual([[12, 1, 'error', expect.stringMatching(/^bars "T", label: .*nope/)]]);
  });

  it('evaluates label cells first, the only ones that may be strings, and builds isolated text', () => {
    const t = { label: ['Y ', { expression: 'row.name' }, '!'], value: 'row.v', show: 'row.on' };
    expect(barsCells(t)).toEqual(['row.name', 'row.v', 'row.on']);
    expect(barsLabelCells(t)).toBe(1);
    const output = new StringOutput();
    const built = generatedBars(t, { count: 1, shown: [0], cells: [[{ kind: 'string', value: 'a\r\nb' }, { kind: 'value', value: 4 }, { kind: 'value', value: 1 }]], end: { kind: 'done' } },
      { stack: 'sum', labels: 'value', format: { kind: 'auto' }, locale: 'en-US', max: undefined, limit: 1, hasUntil: false }, output);
    expect(built.values).toBe('4');
    expect(built.items[0]!.children![0]).toEqual({ tag: 'span', props: { className: ['active-chart-label'] }, children: ['Y ', { tag: 'span', props: { dir: 'auto' }, children: ['a\nb'] }, '!'] });
    expect(output.retainedBytes).toBe(3);
    expect(labelText([{ expression: 'a', format: 'int' }], [{ kind: 'string', value: 'x' }], 'en-US')).toEqual({ text: '⚠ format requires a number', content: ['⚠ format requires a number'], error: 'format requires a number' });
  });
});

describe('constant strings in control labels, column headers and constant titles', () => {
  it.each([
    ['an edit', '::edit[Shares of {{name}}]{input=n}', '.active-input-label', 'Shares of VTI'],
    ['a group legend', ':::radio[Shares of {{name}}]{input=n}\n::option[A]{value=0}\n::option[B]{value=1}\n:::', 'legend', 'Shares of VTI'],
    ['an option', ':::select[S]{input=n}\n::option[{{plans[0].label}} {{value}}]{value=0}\n::option[B]{value=1}\n:::', 'option:first-of-type', 'Basic 0'],
    ['a table title', ':::table[Plans of {{name}}]{rows=plans limit=2}\n::col[V]{value=row.v}\n:::', 'caption', 'Plans of VTI'],
    ['a column header', ':::table[T]{rows=plans limit=2}\n::col[{{name}}]{value=row.v}\n:::', 'thead th', 'VTI'],
    ['a flowchart title', ':::flow[{{name}}]\n::node[N]{id=a}\n:::', 'figcaption', 'VTI'],
  ])('%s', (_, body, selector, text) => {
    const { doc, messages } = render(body + '\n');
    expect(messages).toEqual([]);
    expect(texts(doc, selector)[0]).toBe(text);
  });

  it('escapes the text, in the label and in the accessible name', () => {
    const { doc, messages } = render('::edit[{{hostile}}]{input=n}\n');
    expect(messages).toEqual([]);
    expect(texts(doc, '.active-input-label')).toEqual([SHOWN]);
    expect(doc.querySelector('img')).toBeNull();
  });

  it('refuses a string that reads an input, and a numeric format', () => {
    const edit = (label: string) => render(`::edit[${label}]{input=n}\n`).messages;
    for (const live of ['{{fund}}', '{{live}}']) expect(edit(live)).toEqual([[11, 1, 'error', expect.stringMatching(/^control label: interpolation depends on a Calc input/)]]);
    expect(edit('{{name | int}}')).toEqual([[11, 1, 'error', 'control label: format requires a number']]);
  });

  it.each([
    ['a record array', 'picks = for p in [1, 2] do {label: if n > 1 then "High" else "Low", v: p}', 'picks[0].label'],
    ['a string array', 'names = [if n > 1 then "High" else "Low", "Other"]', 'names[0]'],
    ['an array in a record input', 'input r = {names: ["p", "q"], l: [{s: "u"}]}', 'r.names[0]'],
    ['a record array in a record input', 'input r = {names: ["p", "q"], l: [{s: "u"}]}', 'r.l[0].s'],
    ['a definition over a record input', 'input r = {names: ["p", "q"]}\nfirst = r.names[0]', 'first'],
    ['a copy of an array in a record input', 'input r = {names: ["p", "q"]}\ncp = for s in r.names do s', 'cp[0]'],
    ['an array built on another', 'base = for p in [1, 2] do {label: if n > 1 then "High" else "Low", v: p}\nmore = for b in base do {label: b.label}', 'more[1].label'],
  ])('refuses a string read from %s that depends on an input', (_, calc, expression) => {
    const page = (body: string) => render(`${body}\n`, `\`\`\`calc\ninput n = 1 in 0..3\nrows = [{v: 1}, {v: 2}]\n${calc}\n\`\`\`\n\n`).messages.map(m => m[3]);
    const refused = [expect.stringMatching(/interpolation depends on a Calc input/)];
    expect(page(`::edit[Plan {{${expression}}}]{input=n}`)).toEqual(refused);
    expect(page(`:::table[Plan {{${expression}}}]{rows=rows limit=2}\n::col[V]{value=row.v}\n:::`)).toEqual(refused);
    expect(page(`:::table[T]{rows=rows limit=2}\n::col[{{${expression}}}]{value=row.v}\n:::`)).toEqual(refused);
  });

  it('treats a constant string label as its text: duplicates and empty labels are errors', () => {
    const texts = (body: string) => render(`${body}\n`, '```calc\nname = "VTI"\nempty = ""\nrows = [{v: 1}, {v: 2}]\n```\n\n').messages.map(m => m[3]);
    expect(texts(':::bars[T]\n::bar[A]\n::segment[{{name}}]{value=1}\n::segment[VTI]{value=1}\n:::')).toEqual([expect.stringContaining('appears twice')]);
    expect(texts(':::line[T]{rows=rows limit=2}\n::series[{{name}}]{value=row.v}\n::series[VTI]{value=row.v}\n:::')).toEqual([expect.stringContaining('appears twice')]);
    expect(texts(':::pie[P]\n::slice[{{empty}}]{value=1}\n:::')).toHaveLength(1);
    expect(texts(':::bars[{{empty}}]\n::bar[A]{value=1}\n:::')).toEqual([expect.stringContaining('nonempty')]);
  });

  it('gives a hidden chart the same checks as a shown one', () => {
    const messages = (body: string) => render(`${body}\n`, '```calc\ninput n = 1 in 0..3\nname = "VTI"\n```\n\n').messages.map(m => m[3]);
    const both = (chart: string) => [messages(chart), messages(`::::when[n > 2]\n${chart}\n::::`)];
    const [shown, hidden] = both(':::bars[T]\n::bar[A]\n::segment[{{name}}]{value=1}\n::bar[B]\n::segment[VTI]{value=1}\n:::');
    expect([shown, hidden]).toEqual([[], []]);
    const page = render('::::when[n > 2]\n:::bars[T]\n::bar[A]\n::segment[{{name}}]{value=1}\n::bar[B]\n::segment[VTI]{value=1}\n:::\n::::\n', '```calc\ninput n = 1 in 0..3\nname = "VTI"\n```\n\n');
    expect(page.doc.body.textContent).not.toContain('⚠');
    const twice = messages(':::bars[T]\n::bar[A]\n::segment[{{name}}]{value=1}\n::segment[VTI]{value=1}\n:::');
    expect(twice).toEqual([expect.stringContaining('appears twice')]);
  });

  it('leaves flowchart node labels numeric', () => {
    expect(render(':::flow[F]\n::node[{{name}}]{id=a}\n:::\n').messages).toEqual([[12, 1, 'error', expect.stringContaining('a number is needed here; this is a string')]]);
  });
});

describe('the 256 KiB budget of displayed Calc text', () => {
  const big = (body: string) => render(body, `\`\`\`calc\nunit = "${'x'.repeat(4096)}"\nrows = for i in range(1, 64) do { t: unit, v: i }\ntwo = [{v: 1}, {v: 2}]\n\`\`\`\n\n`);

  it('counts chart labels with values and generated rows', () => {
    const pie = (n: number) => `:::pie[P]\n${Array.from({ length: n }, () => '::slice[{{unit}}]{value=1}\n').join('')}:::\n\n`;
    expect(big(pie(24) + pie(24) + pie(16)).messages).toEqual([]);
    const over = big(pie(24) + pie(24) + pie(16) + ':value[unit]\n');
    expect(over.messages).toEqual([[80, 1, 'error', STRING_OUTPUT_LIMIT]]);
    const bars = big(':value[unit]\n\n:::bars[T]{rows=rows limit=64}\n::bar[{{row.t}}]{value=row.v}\n:::\n');
    expect(bars.messages).toEqual([[10, 1, 'error', `bars "T", label (row 64): ${STRING_OUTPUT_LIMIT}`]]);
    expect(texts(bars.doc, '.active-text-limit')).toEqual([`⚠ ${STRING_OUTPUT_LIMIT}`]);
  });

  it('counts a stacked segment once for the legend and once per bar, and a line label again in the data table', () => {
    const stacked = (bars: number) => `:::bars[T]\n${Array.from({ length: bars }, (_, b) => `::bar[B${b}]\n::segment[{{unit}}{{unit}}{{unit}}]{value=1}\n`).join('')}:::\n`;
    expect(big(stacked(20)).messages).toEqual([]);
    expect(big(stacked(21)).messages).toEqual([[9, 1, 'error', `chart label: unit: ${STRING_OUTPUT_LIMIT}`]]);
    const line = (n: number) => `:::line[L ${'{{unit}}'.repeat(n)}]{rows=two limit=2}\n::series[S]{value=row.v}\n:::\n`;
    expect(big(line(32)).messages).toEqual([]);
    const over = big(line(33));
    expect(over.messages).toEqual([[7, 1, 'error', `chart label: unit: ${STRING_OUTPUT_LIMIT}`]]);
    expect(texts(over.doc, 'caption .active-text-limit')).toHaveLength(2);
    expect(over.doc.querySelector('figcaption .active-error')).toBeNull();
  });
});

it('refuses a string input in a chart label of a quiz question, as in :value', () => {
  const { messages } = render('::::question{type=number}\nPick.\n\n:::pie[Fund {{fund}}]\n::slice[A]{value=1}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n');
  expect(messages.map(m => m[3])).toContainEqual(expect.stringContaining('quizzes can\'t read the string input "fund" yet'));
});
