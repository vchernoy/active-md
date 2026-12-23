// @vitest-environment jsdom
import { renderActive } from '@vchernoy/remark-active';
import { expect, it, onTestFinished } from 'vitest';
import { mount } from '../src/index.js';

/** Missing numbers (#547) in the browser: what shows — follows its inputs and equals a fresh render; what decides keeps its error. */

function page(md: string, quizManifest = false) {
  const { html, messages, quiz } = renderActive(md, { locale: 'en-US', quizManifest });
  const host = document.createElement('div');
  host.innerHTML = html;
  return { host, messages, quiz };
}
function setup(md: string, quizManifest = false) {
  const { host, messages, quiz } = page(md, quizManifest);
  const mounted = mount(host, { locale: 'en-US', ...(quiz ? { quiz } : {}) });
  onTestFinished(() => mounted.destroy());
  return { host, messages, mounted, session: mounted.session, text: (selector: string) => [...host.querySelectorAll(selector)].map(el => el.textContent) };
}
const calc = (n = 0) => `\`\`\`calc
input n = ${n} in 0..3
input y = 5 in 0..10
avg = if n == 0 then none else mean(range(1, n))
never = none
rows = for i in range(1, 3) do { i: i, v: if i <= n then i * 10 - 15 else none, e: if i <= n then i / (n - 2) else none }
\`\`\`

`;

const VIEWS: Record<string, string> = {
  value: 'Mean :value[avg]{format=fixed:1 prefix="$" suffix=" a" good="y > 1"}, twice :value[avg * 2]\n\n| a |\n|---|\n| :value[avg] |',
  math: 'Mean $m = -{{avg | fixed:1}}^2 + x^{{avg}}$\n\n$$\\frac{{{avg}}}{2} \\text{ of {{n}}}$$',
  'labels of a chart': ':::bars[Mean {{avg | fixed:1}} of :value[n]]\n::bar[A :value[avg]]{value=y}\n:::',
  'a flowchart': ':::flow[F]\n::node[Mean {{avg | fixed:1}}]{id=a}\n::node[End]{id=b}\n::edge[{{avg}}]{from=a to=b}\n:::',
  'a table': ':::table[T]{rows=rows limit=3}\n::col[I]{value=row.i}\n::col[V]{value=row.v prefix="$" suffix=" a" good="row.i > 1"}\n:::',
  'a table with errors': ':::table[T]{rows=rows limit=3}\n::col[V]{value=row.v}\n::col[E]{value=row.e}\n:::',
  'a line chart': ':::line[L]{rows=rows limit=3 x=row.v}\n::series[V]{value=row.v}\n::series[I]{value=row.i}\n::series[E]{value=row.e}\n:::',
  'a line chart of one series': ':::line[L]{rows=rows limit=3}\n::series[V]{value=row.v}\n:::',
  'a pie': ':::pie[P]{labels=both}\n::slice[A]{value=avg}\n::slice[Y]{value=y}\n:::',
  'a pie with labels=none': ':::pie[P]{labels=none}\n::slice[A]{value=avg}\n::slice[Y]{value=y}\n:::',
  'a pie of missing slices': ':::pie[P]\n::slice[A]{value=avg}\n::slice[N]{value=never}\n:::',
  'a pie of zeros and missing slices': ':::pie[P]\n::slice[A]{value=avg}\n::slice[Z]{value="y - 5"}\n:::',
  bars: ':::bars[B]\n::bar[A]{value=avg}\n::bar[M]{value=never}\n::bar[Neg]{value="avg - 5"}\n:::',
  'bars with labels=none': ':::bars[B]{labels=none}\n::bar[A]{value=avg}\n::bar[Y]{value=y}\n:::',
  'bars with an error': ':::bars[B]\n::bar[A]{value=avg}\n::bar[E]{value="1 / (n - 2)"}\n:::',
  'bars with show=': ':::bars[B]\n::bar[A]{value=avg show="n != 1"}\n:::',
  ...Object.fromEntries((['total', 'value', 'none'] as const).map(labels => [`stacked bars, labels=${labels}`,
    `:::bars[B]{labels=${labels} stack=${labels === 'value' ? 'percent' : 'sum'}}\n::bar[A]\n::segment[P]{value=avg}\n::segment[Q]{value=y}\n::bar[M]\n::segment[P]{value=1}\n::segment[Q]{value=never}\n:::`])),
  'generated bars': ':::bars[B]{rows=rows limit=3}\n::bar[{{row.i}}: {{row.v}}]{value=row.v}\n:::',
  'generated bars with labels=none': ':::bars[B]{rows=rows limit=3 labels=none}\n::bar[{{row.i}}]{value=row.v}\n:::',
  'generated bars with show=': ':::bars[B]{rows=rows limit=3}\n::bar[{{row.i}}]{value=row.v show="row.i > 1"}\n:::',
  'stacked bars with a segment hidden': ':::bars[B]\n::bar[A]\n::segment[P]{value=avg show="n != 1"}\n::segment[Q]{value=y}\n:::',
  'a stacked bar of missing segments, as shares': ':::bars[B]{stack=percent labels=value}\n::bar[A]\n::segment[P]{value=avg}\n::segment[Q]{value=never}\n::bar[M]\n::segment[P]{value=never}\n::segment[Q]{value=never}\n:::',
  'generated stacked bars': ':::bars[B]{rows=rows limit=3}\n::bar[{{row.i}}]\n::segment[P]{value=row.v}\n::segment[Q]{value=row.i}\n:::',
};

/** The page without the parts that hold the source; attributes in a fixed order. */
function markup(host: HTMLElement): string {
  const copy = host.cloneNode(true) as HTMLElement;
  copy.querySelector('.active-doc')!.removeAttribute('data-active-calc');
  for (const el of copy.querySelectorAll('*')) {
    // Read only by the server's own drawing step; the runtime draws from the values.
    for (const name of ['data-active-pie-shares', 'data-active-bar-values', 'data-active-line-values', 'xmlns']) el.removeAttribute(name);
    const attributes = [...el.attributes].map(a => [a.name, a.name === 'class' ? a.value.split(' ').sort().join(' ') : a.value] as const).sort(([a], [b]) => (a < b ? -1 : 1));
    for (const [name] of attributes) el.removeAttribute(name);
    for (const [name, value] of attributes) if (name !== 'class' || value) el.setAttribute(name, value);
  }
  return copy.innerHTML;
}

it.each(Object.entries(VIEWS))('shows the same as a fresh render as numbers go missing and come back: %s', async (_name, body) => {
  const { host, mounted, session } = setup(calc() + body);
  const seen = new Set<string>();
  for (const n of [1, 0, 3, 2, 0]) {
    expect(session.set('n', n)).toBeUndefined();
    await mounted.settled();
    expect(markup(host)).toBe(markup(page(calc(n) + body).host));
    expect(host.textContent).not.toMatch(/NaN|null|undefined|\[object/);
    seen.add(host.textContent!);
  }
  expect(host.textContent).toContain('—');
  expect(seen.size).toBeGreaterThan(1);
});

it('switches a value between a dash and a number, with its units and tone', () => {
  const { host, messages, session } = setup(calc() + VIEWS.value);
  expect(messages).toEqual([]);
  const first = host.querySelector('output')!;
  const shown = () => [first.textContent, first.className, first.getAttribute('aria-live')];
  expect(shown()).toEqual(['—', 'active-value', 'polite']);
  session.set('n', 3);
  expect(shown()).toEqual(['$2.0 a', 'active-value active-tone-good', 'polite']);
  session.set('n', 0);
  expect(shown()).toEqual(['—', 'active-value', 'polite']);
});

it('removes and draws a slice, a bar and a point', () => {
  const { host, session, text } = setup(`${calc(3)}${VIEWS['a pie']}\n\n${VIEWS['generated bars']}\n\n${VIEWS['a line chart of one series']}`);
  const state = () => [text('.active-pie .active-chart-share'), host.querySelectorAll('.active-chart-slice').length, text('.active-bars .active-chart-share'),
    host.querySelectorAll('.active-chart-bar').length, text('.active-line tbody td'), host.querySelector('.active-line-path')?.getAttribute('d')?.match(/[ML]/g)?.join('')];
  expect(state()).toEqual([['2 (29%)', '5 (71%)'], 2, ['-5', '5', '15'], 3, ['-5', '5', '15'], 'MLL']);
  session.set('n', 2);
  expect(state()).toEqual([['1.5 (23%)', '5 (77%)'], 2, ['-5', '5', '—'], 2, ['-5', '5', '—'], 'ML']);
  session.set('n', 0);
  expect(state()).toEqual([['—', '5 (100%)'], 1, ['—', '—', '—'], 0, ['—', '—', '—'], undefined]);
  expect(text('.active-line .active-chart-status')).toEqual(['Nothing to show: no series has a value.']);
  expect(text('.active-error')).toEqual([]);
});

it('updates a fallback and a test as a number goes missing and comes back', () => {
  const { host, messages, session } = setup(`${calc()}Mean :value[avg ?? -1]

:::when[isNone(avg)]
No data yet.
:::

:::when[not isNone(avg)]
Mean :value[avg].
:::
`);
  expect(messages).toEqual([]);
  const shown = () => [host.querySelector('output')!.textContent, ...[...host.querySelectorAll<HTMLElement>('[data-active-when]')].map(el => !el.hidden)];
  expect([shown(), session.get('avg')]).toEqual([['-1', true, false], { kind: 'none' }]);
  session.set('n', 3);
  expect([shown(), session.get('avg')]).toEqual([['2', false, true], { kind: 'value', value: 2 }]);
  expect(host.querySelectorAll('output')[1]!.textContent).toBe('2');
  session.set('n', 0);
  expect([shown(), session.get('avg')]).toEqual([['-1', true, false], { kind: 'none' }]);
});

it('keeps the error of a place that decides on a number that can be missing', () => {
  const NEEDED = '"avg" can be missing, and a value is needed here; use avg ?? 0, or test isNone(avg) first';
  const { host, messages, session, text } = setup(`${calc()}n :value[n]{good=avg}\n\n::meter[M]{value=avg min=0 max=3}\n\n::button[Go]{apply="{n: avg}"}\n\n:::table[T]{rows=rows limit=3}\n::col[V]{value=row.v bad=row.v}\n:::\n`);
  expect(messages.map(m => m.severity)).toEqual(['error', 'error', 'error', 'error']);
  for (const n of [2, 0, 3]) {
    session.set('n', n);
    expect(text('.active-error')).toContain(`⚠ meter value: ${NEEDED}`);
    expect(host.querySelector('output')!.className).toBe('active-value');
    expect(host.querySelector('output')!.textContent).toBe(String(n));
    // The column still shows its numbers; only its tone is gone.
    expect(text('tbody th')).toEqual([1, 2, 3].map(i => (i <= n ? String(i * 10 - 15) : '—')));
    expect(host.querySelector('[class*=active-tone]')).toBeNull();
  }
  expect(session.apply('{ n: avg }')).toContain('"avg" can be missing, and the input "n" needs a value');
});

it('shows — in a quiz question, from the numbers the attempt started with', () => {
  const { host, messages, session, text } = setup(`${calc()}:::question{type=number}\nThe mean is :value[avg].\n\n:answer[n]\n:::\n\n::quiz-submit[Check]\n\nNow :value[avg].\n`, true);
  expect(messages).toEqual([]);
  const button = host.querySelector<HTMLButtonElement>('[data-active-quiz-group] button')!;
  expect(text('output')).toEqual(['—', '—']);
  session.set('n', 3);
  button.click();
  expect(text('output')).toEqual(['2', '2']);
  // A started attempt keeps its numbers.
  session.set('n', 0);
  expect(text('output')).toEqual(['2', '—']);
});

it('shows the dash in a label of a part that was hidden at first', async () => {
  const { host, mounted, session } = setup(calc(1) + '::::when[n != 1]\n:::bars[Mean {{never}}]\n::bar[A {{never}}]{value=y}\n:::\n::::');
  expect(host.querySelector('[data-active-when]')!.hasAttribute('hidden')).toBe(true);
  expect(session.set('n', 2)).toBeUndefined();
  await mounted.settled();
  expect(host.querySelector('[data-active-when]')!.hasAttribute('hidden')).toBe(false);
  expect(host.querySelector('.active-chart-title')!.textContent).toBe('Mean —');
  expect(host.querySelector('.active-chart-label')!.textContent).toBe('A —');
});
