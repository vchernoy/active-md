// @vitest-environment jsdom
import { renderActive } from '@vchernoy/remark-active';
import { expect, it, onTestFinished } from 'vitest';
import { mount } from '../src/index.js';

/** Missing numbers (#547) in the browser: a page that handles them follows its inputs, and one that shows them keeps its error. */

function setup(md: string) {
  const { html, messages } = renderActive(md, { locale: 'en-US' });
  const host = document.createElement('div');
  host.innerHTML = html;
  const mounted = mount(host, { locale: 'en-US' });
  onTestFinished(() => mounted.destroy());
  return { host, messages, session: mounted.session };
}
const calc = `\`\`\`calc
input n = 0 in 0..3
avg = if n == 0 then none else mean(range(1, n))
\`\`\`

`;

it('updates a fallback and a test as a number goes missing and comes back', () => {
  const { host, messages, session } = setup(`${calc}Mean :value[avg ?? -1]

:::when[isNone(avg)]
No data yet.
:::

:::when[not isNone(avg) and (avg ?? 0) > 1]
Above one.
:::
`);
  expect(messages).toEqual([]);
  const shown = () => [host.querySelector('output')!.textContent, ...[...host.querySelectorAll<HTMLElement>('[data-active-when]')].map(el => !el.hidden)];
  expect([shown(), session.get('avg')]).toEqual([['-1', true, false], { kind: 'none' }]);
  session.set('n', 3);
  expect([shown(), session.get('avg')]).toEqual([['2', false, true], { kind: 'value', value: 2 }]);
  session.set('n', 0);
  expect([shown(), session.get('avg')]).toEqual([['-1', true, false], { kind: 'none' }]);
});

it('keeps the analysis error of a value that can be missing', () => {
  const { host, messages, session } = setup(`${calc}Mean :value[avg], n :value[n], math $m = {{avg}}$\n\n::button[Go]{apply="{n: avg}"}\n`);
  expect(messages.map(m => m.severity)).toEqual(['error', 'error', 'error']);
  const error = '⚠ "avg" can be missing, and a value is needed here; use avg ?? 0, or test isNone(avg) first';
  for (const n of [2, 0, 3]) {
    session.set('n', n);
    expect(host.querySelector('.active-error')!.textContent).toBe(error);
    expect(host.querySelector('output')!.textContent).toBe(String(n));
    expect(host.textContent).not.toMatch(/NaN|null|undefined|\[object/);
  }
  expect(session.apply('{ n: avg }')).toContain('"avg" can be missing, and the input "n" needs a value');
});
