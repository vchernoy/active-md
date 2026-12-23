// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

/** Text built from numbers (#551): the browser prints what the server printed, and follows the inputs. */

afterEach(() => { document.body.innerHTML = ''; });

const page = `\`\`\`calc
input last = 2025 in 2022..2030
input rate = 1234.5 in 0..9999
rows = for i in range(1, 2) do {name: join(text(i, "int"), ": 2022-", text(last, "plain"), " ", text(rate * i, "fixed:1")), v: i}
label = join("Rate ", text(rate, "auto"))
fixed = join("Rate ", text(1234.5, "auto"))
\`\`\`

:slider{input=last} :edit[Rate]{input=rate} :value[label] :value[fixed] :value[text(rate, "compact:2")]

:::table[Rows]{rows=rows limit=5}
::col[Name]{value=row.name}
::col[V]{value=row.v}
:::

:::bars[Bars {{label}}]{rows=rows limit=5}
::bar[{{row.name}}]{value=row.v}
:::

:::pie[Pie]
::slice[{{label}}]{value=1}
::slice[Other]{value=2}
:::

:::when[label == fixed]
Unchanged
:::
`;
const words = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.active-value, th, td, figcaption, .active-chart-label, [data-active-when]')]
  .map(el => `${el.hidden ? 'hidden ' : ''}${el.textContent!.replace(/\s+/g, ' ').trim()}`);
const show = (locale: string | undefined, source = page) => {
  const { html, messages } = renderActive(source, locale === undefined ? {} : { locale });
  expect(messages).toEqual([]);
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.append(root);
  return root;
};

it.each([['en-US', '1,234.5', '7.5'], ['ru-RU', '1 234,5', '7,5'], [undefined, '1,234.5', '7.5']])('agrees with the server in %s, at first and after a change', (locale, before, after) => {
  const root = show(locale);
  const first = words(root);
  expect(first.join('\n')).toContain(`1: 2022-2025 ${before}`);
  expect(first.join('\n')).toContain(`Rate ${before}`);
  expect(first).toContain('Unchanged');
  const live = mount(root, locale === undefined ? {} : { locale });
  expect(words(root)).toEqual(first);

  live.session.set('last', 2029);
  live.session.set('rate', 7.5);
  const changed = words(root);
  expect(changed.join('\n')).toContain(`2: 2022-2029 ${locale === 'ru-RU' ? '15,0' : '15.0'}`);
  expect(changed.join('\n')).toContain(`Rate ${after}`);
  expect(changed).toContain('hidden Unchanged');
  // The updated page reads as a page rendered with those values.
  const again = show(locale, page.replace('last = 2025', 'last = 2029').replace('rate = 1234.5', 'rate = 7.5'));
  expect(changed).toEqual(words(again));

  live.resetInputs();
  expect(words(root)).toEqual(first);
  live.destroy();
});
