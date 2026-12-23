// @vitest-environment jsdom
import { renderActive } from '@vchernoy/remark-active';
import { expect, it, onTestFinished } from 'vitest';
import { mount } from '../src/index.js';

/** Calc strings in chart titles and labels (#605) in the browser: the same markup as a fresh server render, on every update. */

const HOSTILE = '</span><img src=x onerror="run()"> **b** & \r\n\u0000 مرحبا';
const SHOWN = HOSTILE.replace('\r\n', '\n').replace('\u0000', '\ufffd');

const calc = (n = 0, fund = 'VOO') => `\`\`\`calc
input n = ${n} in 0..3
input fund = "${fund}" in ["VOO", "SPY"]
name = "VTI"
plans = [{label: "Basic", v: 2}, {label: ${JSON.stringify(HOSTILE)}, v: 3}, {label: "", v: 1}]
live = if n < 3 then plans[n].label else fund
kinds = for i in range(0, n) do { label: if i < 3 then plans[i].label else fund, v: i + 1, on: i != 1 }
\`\`\`

`;

function server(md: string): HTMLElement {
  const el = document.createElement('div');
  el.innerHTML = renderActive(md, { locale: 'en-US' }).html;
  return el;
}
function setup(md: string) {
  const { html, messages } = renderActive(md, { locale: 'en-US' });
  const host = document.createElement('div');
  host.innerHTML = html;
  const mounted = mount(host, { locale: 'en-US' });
  onTestFinished(() => mounted.destroy());
  return { host, messages, session: mounted.session };
}
// A written chart's runtime redraws from its expressions and leaves the server's drawing values as they were.
const figures = (root: HTMLElement) => [...root.querySelectorAll('figure')].map(el => el.outerHTML.replace(/ xmlns="[^"]*"/g, '').replace(/ data-active-(pie-shares|bar-values)="[^"]*"/g, ''));
const text = (root: HTMLElement, selector: string) => [...root.querySelectorAll(selector)].map(el => el.textContent);

const CHARTS = `:::pie[Pie of {{live}}]
::slice[:value[live] plan]{value=1}
::slice[{{name}}]{value=2 show="n < 2"}
:::

:::bars[Bars of :value[fund]]
::bar[{{live}} {{n}}]{value=n}
::bar[{{fund}}]{value=4 show="n != 1"}
:::

:::bars[Stacked]
::bar[{{fund}}]
::segment[{{live}}]{value=1}
::segment[{{name}}]{value=2}
::bar[B]
::segment[{{live}}]{value=3}
::segment[{{name}}]{value=4}
:::

:::line[Line of {{live}}]{rows=plans limit=3}
::series[{{fund}} and {{live}}]{value="row.v / (n - 2)"}
::series[{{name}}]{value=row.v show="n != 1"}
:::

:::bars[Rows for {{fund}}]{rows=kinds limit=5}
::bar[{{row.label}} ({{row.v | fixed:1}})]{value=row.v show=row.on}
:::

:::bars[Stacked rows]{rows=kinds limit=5}
::bar[{{row.label}}]
::segment[{{name}}]{value=row.v}
::segment[Rest]{value=1}
:::
`;

it('updates string labels, names and generated rows to what a fresh render gives', () => {
  const { host, messages, session } = setup(calc() + CHARTS);
  expect(messages).toEqual([]);
  for (const [n, fund] of [[1, 'VOO'], [1, 'SPY'], [3, 'SPY'], [2, 'SPY'], [0, 'VOO'], [3, 'VOO']] as const) {
    session.set('n', n);
    session.set('fund', fund);
    expect(figures(host), `${n} ${fund}`).toEqual(figures(server(calc(n, fund) + CHARTS)));
  }
});

it('writes hostile text as text, in labels and in the names for assistive technology', () => {
  const { host, session } = setup(calc() + CHARTS);
  session.set('n', 1);
  expect(host.querySelector('img, figure strong')).toBeNull();
  expect(text(host, '.active-pie .active-chart-label')).toEqual([`${SHOWN} plan`, 'VTI']);
  expect(host.querySelector('.active-pie-graphic')!.getAttribute('aria-label')).toBe(`Pie chart: Pie of ${SHOWN}`);
  expect(text(host, '.active-bars-stacked:not([data-active-row-label]) .active-bars-list > li')[1]).toBe(`B: ${SHOWN} 3, VTI 4; total 7`);
  expect(text(host, 'caption')).toEqual([`Line of ${SHOWN}`]);
  expect(text(host, 'thead th')).toEqual(['Row', `VOO and ${SHOWN}`, 'VTI']);
  const rows = [...host.querySelectorAll<HTMLElement>('[data-active-row-label]:not(.active-bars-stacked) .active-bars-list > li')];
  expect(rows.map(li => [li.hidden, li.querySelector('.active-chart-label')!.textContent])).toEqual([[false, 'Basic (1.0)'], [true, `${SHOWN} (2.0)`]]);
  // A failing series is named in the status by its current text.
  session.set('n', 2);
  session.set('fund', 'SPY');
  expect(text(host, '.active-line > .active-chart-status')).toEqual(['⚠ SPY and , row 1: division by zero']);
});

it('fills in a hidden chart when it is revealed', () => {
  const md = '::::when[n > 0]\n:::pie[{{live}}]\n::slice[{{name}}]{value=1}\n:::\n::::\n';
  const { host, session } = setup(calc() + md);
  expect(text(host, 'figcaption, .active-chart-label')).toEqual(['', '']);
  session.set('n', 3);
  expect(text(host, 'figcaption, .active-chart-label')).toEqual(['VOO', 'VTI']);
  expect([...host.querySelectorAll<HTMLElement>('figure span[data-active-value]')].map(el => el.dir)).toEqual(['auto', 'auto']);
});

it('shares the text budget with the server, and rebuilds what a freed label is part of', () => {
  const source = (large: number) => `\`\`\`calc
input large = ${large} in 0..1
unit = "${'x'.repeat(4096)}"
label = if large then unit else "small"
rows = [{t: "Row", v: 1}]
last = "End"
\`\`\`

${Array.from({ length: 32 }, () => ':value[label]').join(' ')}

${Array.from({ length: 32 }, () => ':value[label]').join(' ')}

:::bars[{{last}}]
::bar[A]
::segment[{{last}}]{value=1}
:::

:::bars[Rows]{rows=rows limit=1}
::bar[{{row.t}}]{value=row.v}
:::
`;
  const { host, session, messages } = setup(source(1));
  expect(messages).toEqual([expect.objectContaining({ message: expect.stringContaining('256 KiB') })]);
  expect(host.querySelectorAll('figure .active-text-limit')).toHaveLength(3);
  for (let i = 0; i < 2; i++) {
    // The labels don't depend on the input; they are retried because the values released their text.
    session.set('large', 0);
    expect(host.querySelector('.active-text-limit')).toBeNull();
    expect(text(host, 'figcaption')).toEqual(['End', 'Rows']);
    expect(host.querySelector('.active-bars-list')!.getAttribute('aria-label')).toBe('Bar chart: End');
    expect(text(host, '.active-bars-list > li')).toEqual(['A: End 1; total 1', 'Row1']);
    session.set('large', 1);
    expect(host.querySelectorAll('output.active-text-limit').length).toBeGreaterThan(0);
  }
});

it('charges a stacked segment for every bar that names it, as the server does', () => {
  const md = (large: number) => `\`\`\`calc
input large = ${large} in 0..1
unit = "${'x'.repeat(4096)}"
label = if large then unit else "small"
\`\`\`

:::bars[T]
${Array.from({ length: 21 }, (_, b) => `::bar[B${b}]\n::segment[{{label}}{{label}}{{label}}]{value=1}\n`).join('')}:::
`;
  const { host, session } = setup(md(0));
  expect(host.querySelector('.active-text-limit')).toBeNull();
  session.set('large', 1);
  // 3 × 22 copies of 4 KiB don't fit in 256 KiB; 2 × 22 do.
  expect(host.querySelectorAll('.active-text-limit')).toHaveLength(1);
  expect(text(host, 'figure')).toEqual(text(server(md(1)), 'figure'));
});
