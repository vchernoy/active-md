// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { renderActive, renderTex, substitute } from '@vchernoy/remark-active';
import { describe, expect, it } from 'vitest';

/** Missing numbers (#547) on the page: every place that shows a number shows — for a missing one; every place that decides on one refuses it. */

// Lines 1–7; a document's first directive is on line 9.
const calc = (n = 0) => `\`\`\`calc
input n = ${n} in 0..3
input y = 5 in 0..10
x = if n == 0 then none else n
rows = for i in range(1, 3) do { i: i, v: if i == n + 2 then none else i * 10, w: if n == 0 then none else i }
never = none
\`\`\`

`;
const render = (body: string, n?: number) => {
  const { html, messages } = renderActive(calc(n) + body, { locale: 'en-US' });
  expect(html).not.toMatch(/\bNaN\b|\bnull\b|\bundefined\b|\[object/);
  return { html, messages: messages.map(m => `${m.severity} ${m.line}:${m.column} ${m.message}`) };
};
/** The rendered body, for a document that must have no diagnostics. */
const clean = (body: string, n?: number) => {
  const { html, messages } = render(body, n);
  expect(messages).toEqual([]);
  return html;
};
const all = (html: string, selector: string) => {
  const host = document.createElement('div');
  host.innerHTML = html;
  return [...host.querySelectorAll(selector)];
};
const texts = (html: string, selector: string) => all(html, selector).map(el => el.textContent);
const cells = (html: string) => texts(html, 'th, td');

describe(':value', () => {
  it('shows — without a format, units or a tone, and the number when there is one', () => {
    const body = ':value[x]{format=fixed:2 prefix="$" suffix=" a" good="y > 1"} and :value[x * 2 + 1]';
    const html = clean(body);
    expect(all(html, 'output').map(el => [el.textContent, el.className, el.getAttribute('aria-live')])).toEqual([['—', 'active-value', 'polite'], ['—', 'active-value', 'polite']]);
    expect(all(clean(body, 3), 'output').map(el => [el.textContent, el.className])).toEqual([['$3.00 a', 'active-value active-tone-good'], ['7', 'active-value']]);
  });

  it('shows — in a table written by hand, in a callout title and inside :::when without a test', () => {
    expect(clean('| a | b |\n|---|---|\n| :value[x] | 1 |')).toMatch(/<td><output [^>]*>—<\/output><\/td>/);
    expect(clean(':::note[Mean :value[x]]\nText\n:::')).toMatch(/<p class="callout-title">Mean <output [^>]*>—</);
    expect(clean(':::when[n == 0]\n:value[x]\n:::')).toMatch(/>—<\/output>/);
    expect(clean(':::when[not isNone(x)]\n:value[x]\n:::', 2)).toMatch(/>2<\/output>/);
  });

  it('keeps errors apart: a number that failed is not missing', () => {
    const { html } = render(':value[none + 1 / n] :value[x ?? (1 / n)]');
    expect(texts(html, 'output.active-error')).toEqual(['⚠ division by zero', '⚠ division by zero']);
  });

  it('shows — for a constant one', () => {
    expect(texts(clean(':value[never] :value[none] :value[if 1 then 5 else none]'), 'output')).toEqual(['—', '—', '5']);
  });
});

describe('formulas and labels', () => {
  it('set a dash as text in a formula, wherever a number can stand', () => {
    const html = clean('$a = {{x}}$ $-{{x | fixed:2}}^{{x}}$ $\\frac{{{x}}}{2} \\text{m = {{x}}}$');
    expect(html.match(/<mtext[^>]*>—<\/mtext>/g)!.length).toBeGreaterThanOrEqual(4);
    expect(html).not.toMatch(/katex-error|mathcolor/);
    expect(clean('$a = {{x}}$', 2)).toContain('<mn>2</mn>');
  });

  it.each(['-{{x}}', '{{x}}^2', 'e^{{x}}', '2 \\cdot {{x}}', '\\sqrt{{x}}', '\\text{a {{x}} b}', '\\textbf{{{x}}}', '\\operatorname{f{{x}}}', '\\left({{x}}\\right)_{{x}}'])('gives valid TeX for %s', tex => {
    const out = substitute(tex, [{ kind: 'none' }, { kind: 'none' }]);
    expect(renderTex(out, false)).toContain('—');
    expect(renderTex(out, false)).not.toContain('katex-error');
  });

  it('show — in chart titles, chart labels, flowchart labels and the label of generated bars', () => {
    const chart = clean(':::bars[Mean {{x | int}} of :value[x]]\n::bar[A {{x}}]{value=y}\n:::');
    expect(chart).toContain('aria-label="Bar chart: Mean — of —"');
    expect(texts(chart, '.active-value')).toEqual(['—', '—', '—']);
    expect(clean(':::pie[P {{never}}]\n::slice[A]{value=y}\n:::')).toContain('aria-label="Pie chart: P —"');
    expect(clean(':::flow[F]\n::node[Mean {{x | int}}]{id=a}\n:::')).toMatch(/Mean <span class="active-value" data-active-value="x" data-active-format="int">—</);
    expect(clean(':::bars[B]{rows=rows limit=3}\n::bar[{{row.i}}: {{row.v | int}}]{value=row.i}\n:::')).toContain('<span class="active-chart-label">2: —</span>');
  });

  it('refuse one in a label that takes only constants', () => {
    expect(render('::edit[Mean {{never}}]{input=y}').messages[0]).toContain('control label: "never" can be missing, and a value is needed here');
  });
});

describe('generated tables', () => {
  const table = (attrs = '') => `:::table[T]{rows=rows limit=3}\n::col[I]{value=row.i}\n::col[V]{value=row.v ${attrs}}\n:::`;

  it('show — without units and tone', () => {
    const html = clean(table('prefix="$" suffix=" a" format=fixed:1 good="row.i > 0"'));
    expect(cells(html)).toEqual(['I', 'V', '1', '$10.0 a', '2', '—', '3', '$30.0 a']);
    expect(html).toContain('<td>—</td>');
    expect(html.match(/<td class="active-tone-good">/g)).toHaveLength(2);
  });

  it('show — in the row header, and an error in its own cell', () => {
    const html = render(':::table[T]{rows=rows limit=3}\n::col[W]{value=row.w}\n::col[E]{value="row.v / (row.i - 1)"}\n:::').html;
    expect(html).toContain('<th scope="row">—</th><td class="active-error">⚠ division by zero</td>');
    expect(html).toContain('<th scope="row">—</th><td>—</td>');
    expect(html).toContain('<th scope="row">—</th><td>15</td>');
  });

  it('show — for rows made with from and next', () => {
    const html = clean(':::table[T]{from="{ i: 1, v: 5 }" next="{ i: row.i + 1, v: none }" limit=3}\n::col[I]{value=row.i}\n::col[V]{value="row.v * 2"}\n:::');
    expect(cells(html)).toEqual(['I', 'V', '1', '10', '2', '—', '3', '—']);
  });
});

describe('line charts', () => {
  const line = (value: string, attrs = '') => `:::line[L]{rows=rows limit=3 ${attrs}}\n::series[S]{value="${value}"}\n:::`;

  it('leave a gap and show — in the data table, without an error', () => {
    const html = clean(line('row.v', 'x=row.i'));
    expect(html).toContain('data-active-line-values="3|0,1,2|10,,30"');
    // Two dots, one on each side of the gap.
    expect(html).toMatch(/<path class="active-line-path active-chart-c1" d="M[\d.]+ [\d.]+L[\d.]+ [\d.]+M[\d.]+ [\d.]+L[\d.]+ [\d.]+">/);
    expect(cells(html)).toEqual(['x', 'S', '1', '10', '2', '—', '3', '30']);
    expect(html).not.toMatch(/⚠|active-error/);
    expect(html).toMatch(/<p class="active-chart-status" hidden>/);
  });

  it('show — for a missing x', () => {
    const html = clean(line('row.i', 'x=row.v'));
    expect(cells(html)).toEqual(['x', 'S', '10', '1', '—', '2', '30', '3']);
    expect(html).toContain('<span><span>—</span></span>');
  });

  it('say so when no point has a value', () => {
    const html = clean(line('row.w'));
    expect(html).toContain('<p class="active-chart-status">Nothing to show: no series has a value.</p>');
    expect(html).not.toContain('<svg');
    expect(cells(html)).toEqual(['Row', 'S', '0', '—', '1', '—', '2', '—']);
  });

  it('tell a missing point from one that failed', () => {
    const { html, messages } = render(line('row.v / (row.i - 1)'));
    expect(messages).toEqual(['error 10:1 line "L", series "S" (row 1): division by zero']);
    expect(cells(html)).toEqual(['Row', 'S', '0', '⚠ division by zero', '1', '—', '2', '15']);
    expect(html.match(/<td class="active-error">/g)).toHaveLength(1);
  });
});

describe('pie charts', () => {
  const pie = (values: string[], attrs = '') => `:::pie[P]${attrs}\n${values.map((v, i) => `::slice[S${i + 1}]{value="${v}"}`).join('\n')}\n:::`;
  const status = (html: string) => /<p class="active-chart-status"[^>]*>([^<]*)</.exec(html)![1];

  it('leave the slice out and show — in the legend, whatever the labels', () => {
    const html = clean(pie(['30', 'x', '10'], '{labels=both}'));
    expect(texts(html, '.active-chart-share')).toEqual(['30 (75%)', '—', '10 (25%)']);
    expect(html.match(/<path /g)).toHaveLength(2);
    expect(html).toContain('data-active-pie-shares="0.75,0,0.25"');
    expect(texts(clean(pie(['30', 'x'], '{labels=none}')), '.active-chart-share')).toEqual(['', '—']);
  });

  it('say why when nothing can be drawn', () => {
    expect(status(clean(pie(['x', 'never'])))).toBe('Nothing to show: no slice has a value.');
    expect(status(clean(pie(['x', 'y - 5'])))).toBe('Nothing to show: every slice is 0 or missing.');
    expect(status(clean(pie(['y - 5'])))).toBe('Nothing to show: every slice is 0.');
    expect(status(clean(':::pie[P]\n::slice[A]{value=x show="y > 9"}\n:::'))).toBe('Nothing to show.');
    const html = clean(pie(['x', 'never']));
    expect(texts(html, '.active-chart-share')).toEqual(['—', '—']);
    expect(html).not.toContain('<svg');
  });

  it('show only the error when a slice fails', () => {
    const { html, messages } = render(pie(['x', '1 / n', 'y']));
    expect(messages).toEqual(['error 11:1 slice "S2": division by zero']);
    expect(texts(html, '.active-chart-share')).toEqual(['', '⚠ division by zero', '']);
  });
});

describe('bar charts', () => {
  const bars = (attrs = '') => `:::bars[B]${attrs}\n::bar[A]{value=y}\n::bar[M]{value=x}\n:::`;

  it('draw no bar and show —, visible with labels=none too', () => {
    const html = clean(bars());
    expect(texts(html, '.active-chart-share')).toEqual(['5', '—']);
    expect(html.match(/<rect /g)).toHaveLength(1);
    expect(texts(clean(bars('{labels=none}')), '.active-chart-share:not(.active-visually-hidden)')).toEqual(['—']);
  });

  it('keep their rows when every value is missing', () => {
    const html = clean(':::bars[B]\n::bar[A]{value=x}\n::bar[M]{value=never}\n:::');
    expect(texts(html, '.active-chart-share')).toEqual(['—', '—']);
    expect(html).not.toMatch(/<rect |role="list"[^>]* hidden/);
  });

  it('show only the error when a bar fails', () => {
    const { html, messages } = render(':::bars[B]\n::bar[A]{value=x}\n::bar[M]{value="1 / n"}\n:::');
    expect(messages).toEqual(['error 11:1 bar "M": division by zero']);
    expect(texts(html, '.active-chart-share')).toEqual(['', '⚠ division by zero']);
  });

  it('do the same for generated rows', () => {
    const generated = (attrs = '') => `:::bars[B]{rows=rows limit=3 ${attrs}}\n::bar[{{row.i}}]{value=row.v}\n:::`;
    const html = clean(generated());
    expect(texts(html, '.active-chart-share')).toEqual(['10', '—', '30']);
    expect(html.match(/<rect /g)).toHaveLength(2);
    expect(texts(clean(generated('labels=none')), '.active-chart-share:not(.active-visually-hidden)')).toEqual(['—']);
  });

  const stacked = (attrs: string) => `:::bars[B]${attrs}\n::bar[A]\n::segment[P]{value=y}\n::segment[Q]{value=x}\n::bar[M]\n::segment[P]{value=3}\n::segment[Q]{value=1}\n:::`;
  it('name the missing segment, and give no total for a bar with one', () => {
    const html = clean(stacked(''));
    expect(texts(html, '.active-bar-part')).toEqual(['P 5', ', Q —', 'P 3', ', Q 1']);
    expect(texts(html, '.active-chart-share')).toEqual(['—', '4']);
    expect(html.match(/<rect /g)).toHaveLength(3);
    // The shares are of the segments that are there.
    expect(texts(clean(stacked('{stack=percent}')), '.active-bar-part')).toEqual(['P 5 (100%)', ', Q —', 'P 3 (75%)', ', Q 1 (25%)']);
    expect(texts(clean(stacked('{labels=none}')), '.active-chart-share:not(.active-visually-hidden)')).toEqual(['—']);
    expect(texts(clean(stacked('{labels=value}')), '.active-chart-share.active-visually-hidden')).toEqual(['—', '4']);
  });

  it('do the same for generated stacked rows', () => {
    const html = clean(':::bars[B]{rows=rows limit=3}\n::bar[{{row.i}}]\n::segment[P]{value=row.i}\n::segment[Q]{value=row.v}\n:::');
    expect(texts(html, '.active-bar-part')).toEqual(['P 1', ', Q 10', 'P 2', ', Q —', 'P 3', ', Q 30']);
    expect(texts(html, '.active-chart-share')).toEqual(['11', '—', '33']);
  });

  it('leave a hidden item hidden', () => {
    const html = clean(':::bars[B]\n::bar[A]{value=y}\n::bar[M]{value=x show="y > 9"}\n:::');
    expect(all(html, 'li').map(li => [li.hasAttribute('hidden'), li.querySelector('.active-chart-share')!.textContent])).toEqual([[false, '5'], [true, '']]);
  });
});

describe('a place that decides', () => {
  const NEEDED = '"x" can be missing, and a value is needed here; use x ?? 0, or test isNone(x) first';
  const COMPARED = `"x" can be missing, and ">" can't compare a missing number; use x ?? 0, or test isNone(x) first`;
  const ROW = '"row.v" can be missing, and a value is needed here; use row.v ?? 0, or test isNone(row.v) first';
  it.each([
    ['a tone', ':value[y]{good=x}', `9:1 value good: ${NEEDED}`],
    ['a tone that compares', ':value[x]{bad="x > 1"}', `9:1 value bad: ${COMPARED}`],
    ['a condition', ':::when[x]\ntext\n:::', `9:1 in :::when[x]: ${NEEDED}`],
    ['an action', '::button[Go]{apply="{y: x}"}', '9:1 apply: "x" can be missing, and the input "y" needs a value; use x ?? 0, or test isNone(x) first'],
    ['a disabled condition', '::edit[Y]{input=y disabled=x}', `9:1 disabled: ${NEEDED}`],
    ['show= of a slice', ':::pie[P]\n::slice[A]{value=y show=x}\n:::', `10:1 slice "A" show: ${NEEDED}`],
    ['show= of a bar', ':::bars[B]\n::bar[A]{value=x show=x}\n:::', `10:1 bar "A" show: ${NEEDED}`],
    ['show= of a generated bar', ':::bars[B]{rows=rows limit=3}\n::bar[{{row.v}}]{value=row.v show=row.v}\n:::', `10:1 bars "B", show: ${ROW}`],
    ['show= of a series', ':::line[L]{rows=rows limit=3}\n::series[S]{value=row.v show=x}\n:::', `10:1 series "S" show: ${NEEDED}`],
    ['the max of a chart', ':::bars[B]{max=never}\n::bar[A]{value=y}\n:::', '9:1 max needs a finite numeric constant ("never" can be missing, and a value is needed here; use never ?? 0, or test isNone(never) first)'],
    ['the limit of a table', ':::table[T]{rows=rows limit=never}\n::col[I]{value=row.i}\n:::', '9:1 limit needs a finite numeric constant ("never" can be missing, and a value is needed here; use never ?? 0, or test isNone(never) first)'],
    ['until', ':::table[T]{rows=rows limit=3 until=row.v}\n::col[I]{value=row.i}\n:::', '9:1 table "T": until: "row.v" can be missing, and a condition needs a number; use row.v ?? 0, or test isNone(row.v) first'],
    ['a sort key', ':::table[T]{rows=rows limit=3 sortBy=row.v}\n::col[V]{value=row.v}\n:::', `9:1 table "T", sortBy: ${ROW}`],
    ['a tone of a column', ':::table[T]{rows=rows limit=3}\n::col[V]{value=row.v good=row.v}\n:::', `10:1 table "T", column "V" good: ${ROW}`],
    ['a meter', '::meter[M]{value=x min=0 max=3}', `9:1 meter value: ${NEEDED}`],
    ['a grid', '::grid[G]{total=10 filled=x}', `9:1 grid filled: ${NEEDED}`],
    ['a number line', ':::numberline[N]{min=0 max=3}\n::point[A]{value=x}\n:::', `10:1 point "A" value: ${NEEDED}`],
    ['a shape', '::circle[C]{r=x}', `9:1 circle r: ${NEEDED}`],
    ['a highlighted step', ':::flow[F]\n::node[A]{id=a active=x}\n:::', `10:1 node "a": active: ${NEEDED}`],
  ])('is an error: %s', (_name, body, message) => {
    expect(render(body).messages).toContain(`error ${message}`);
  });

  it('gives a table cell no tone when its condition was refused', () => {
    const { html, messages } = render(':::table[T]{rows=rows limit=3}\n::col[V]{value=row.v good=row.v}\n:::');
    expect(messages).toHaveLength(1);
    expect(cells(html)).toEqual(['V', '10', '—', '30']);
    expect(html).not.toContain('active-tone');
  });

  it('is an error in a calc block, at its line in the document', () => {
    const { messages } = renderActive('Text.\n\n```calc\nx = none\ny = x > 1\n```\n');
    expect(messages.map(m => [m.severity, m.line, m.column, m.message])).toEqual([['error', 5, 5, COMPARED]]);
  });
});

describe('quizzes', () => {
  const quiz = (question: string, answer = '5') => renderActive(`${calc()}:::question{type=number}\n${question}\n\n:answer[${answer}]\n:::\n\n::quiz-submit[Check]\n`, { locale: 'en-US', quizManifest: true });

  it('show — in a question', () => {
    const { html, messages, quiz: manifest } = quiz('Mean :value[x], $m = {{x}}$');
    expect(messages).toEqual([]);
    expect(manifest).toBeDefined();
    expect(html).toMatch(/data-active-value="x"[^>]*>—</);
  });

  it('refuse one as an answer or a condition', () => {
    expect(quiz('Q', 'x').messages.map(m => m.message)).toEqual([expect.stringContaining('quiz answer: "x" can be missing')]);
    expect(quiz('Q', 'x').quiz).toBeUndefined();
  });

  it('still refuse a question that reads a structured input through a missing number', () => {
    const { messages } = renderActive('```calc\ninput xs = [1] in [1, 2]\nm = if len(xs) == 0 then none else sum(xs)\n```\n\n:::question{type=number}\n:value[m]\n\n:answer[1]\n:::\n\n::quiz-submit[Check]\n', { quizManifest: true });
    expect(messages.map(m => m.message)).toContain(`quiz question: quizzes can't read the array input "xs" yet`);
  });
});

it('the long runs example has no diagnostics when no run, or every run, is long enough', () => {
  const source = readFileSync('examples/long-runs.md', 'utf8');
  for (const [least, first] of [[13, '—'], [0, '6.15 min/km']] as const) {
    const { html, messages } = renderActive(source.replace('least = 8', `least = ${least}`), { locale: 'en-US' });
    expect(messages).toEqual([]);
    expect(texts(html, 'strong output')).toEqual([first]);
  }
});
