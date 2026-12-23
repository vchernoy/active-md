// @vitest-environment jsdom
import { renderActive } from '@vchernoy/remark-active';
import { expect, it, onTestFinished } from 'vitest';
import { mount } from '../src/index.js';

/** good= and bad= on ::col (#605) in the browser: the same cells as a fresh server render, on every update. */

const doc = (least = 0, count = 3, open = 0) => `\`\`\`calc
input least = ${least} in -10..10
input count = ${count} in 0..5
input open = ${open} in 0..1
rows = for i in range(1, count) do { n: i, net: 4 - 2 * i, label: if i > 2 then "late" else "ok" }
\`\`\`

:::table[Net]{rows=rows limit=5 sortBy=row.net}
::col[Year]{value=row.n}
::col[Net]{value=row.net prefix="$" good="row.net > least" bad="row.net < least"}
::col[Status]{value=row.label good='row.label == "ok"' bad="1 / (row.n - least) < 0"}
:::

::::when[open]
:::table[Hidden]{from=1 next="row + 1" limit=2}
::col[N]{value=row good="row > least"}
:::
::::
`;

function setup(md: string) {
  const host = document.createElement('div');
  host.innerHTML = renderActive(md, { locale: 'en-US' }).html;
  const mounted = mount(host, { locale: 'en-US' });
  onTestFinished(() => mounted.destroy());
  return { host, session: mounted.session };
}
const tables = (root: HTMLElement) => [...root.querySelectorAll('.active-table')].map(el => el.outerHTML);
const server = (md: string) => { const el = document.createElement('div'); el.innerHTML = renderActive(md, { locale: 'en-US' }).html; return el; };

it('recolors cells and adds rows with the inputs their conditions read', () => {
  const { host, session } = setup(doc());
  const tones = () => [...host.querySelector('tbody')!.children].map(tr => [...tr.children].map(c => c.className.replace('active-tone-', '')));
  expect(tones()).toEqual([['', 'bad', ''], ['', '', 'good'], ['', 'good', 'good']]);
  // Only the conditions read least.
  session.set('least', -5);
  expect(tones()).toEqual([['', 'good', ''], ['', 'good', 'good'], ['', 'good', 'good']]);
  expect(tables(host)).toEqual(tables(server(doc(-5))));
  // An error in one condition removes the tone of its row only: least = 1 divides by zero in row 1.
  session.set('least', 1);
  expect(tones().map(row => row[2])).toEqual(['', 'good', '']);
  for (const [least, count, open] of [[1, 5, 0], [3, 5, 1], [0, 0, 1], [-1, 2, 1]] as const) {
    session.set('least', least);
    session.set('count', count);
    session.set('open', open);
    expect(tables(host), `${least} ${count} ${open}`).toEqual(tables(server(doc(least, count, open))));
  }
});
