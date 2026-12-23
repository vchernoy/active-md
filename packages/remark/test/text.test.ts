import { renderActive } from '@vchernoy/remark-active';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

/** Text built from numbers (#551) where a page shows it, in the page's locale. */

const calc = `\`\`\`calc
input last = 2025 in 2022..2030
input rate = 1234.5
rows = [{name: join("2022-", text(last, "plain")), v: 1}, {name: join("<b>", text(rate, "fixed:1"), "</b>"), v: 2}]
fixed = join("Rate ", text(1234.5, "fixed:1"))
\`\`\`

`;
const render = (body: string, locale?: string) => {
  const { html, messages } = renderActive(calc + body, locale === undefined ? {} : { locale });
  return { doc: new JSDOM(html).window.document, messages: messages.map(m => [m.line, m.column, m.severity, m.message]) };
};
const texts = (doc: Document, selector: string) => [...doc.querySelectorAll(selector)].map(el => el.textContent);

describe('text and join on a page', () => {
  it.each([['en-US', '1,234.5'], ['ru-RU', '1\u00a0234,5'], ['de-DE', '1.234,5'], [undefined, '1,234.5']])('prints values, cells and labels in %s', (locale, number) => {
    const { doc, messages } = render(`:value[rows[0].name] :value[text(rate, "fixed:1")]

:::table[{{fixed}}]{rows=rows limit=5}
::col[Name]{value=row.name}
::col[V]{value=row.v}
:::

:::bars[Bars of :value[rows[0].name]]{rows=rows limit=5}
::bar[{{row.name}}]{value=row.v}
:::

:::pie[P]
::slice[{{rows[1].name}}]{value=1}
::slice[Now {{join("in ", text(last, "plain"))}}]{value=2}
:::

:::when[text(rate, "fixed:1") == "1,234.5"]
As in English
:::
`, locale);
    expect(messages).toEqual([]);
    expect(texts(doc, 'p > .active-value')).toEqual(['2022-2025', number]);
    expect(doc.querySelector('table caption')?.textContent).toBe(`Rate ${number}`);
    expect(texts(doc, 'tbody tr > :first-child')).toEqual(expect.arrayContaining(['2022-2025', `<b>${number}</b>`]));
    expect(doc.body.textContent).toContain('Bars of 2022-2025');
    expect(doc.body.textContent).toContain('Now in 2025');
    expect(doc.querySelector('b')).toBeNull();
    const when = [...doc.querySelectorAll<HTMLElement>('[data-active-when]')].find(el => el.textContent!.includes('As in English'));
    expect(when?.hidden).toBe(number !== '1,234.5');
  });

  it('reports mistakes at their place in the document', () => {
    const { messages } = render(':value[text(last)]\n\n:value[join("a", last)]\n\n:value[text(last, "plain")]{format=int}\n\n$x = {{text(last, "plain")}}$\n');
    expect(messages).toEqual([
      [8, 1, 'error', expect.stringContaining('text needs a format after the number: text(x, "plain") for a year')],
      [10, 1, 'error', expect.stringContaining('join takes strings, and "last" is a number; use text(last, "plain")')],
      [12, 1, 'error', expect.stringContaining('format requires a number')],
      [14, 1, 'error', expect.stringContaining('a number is needed here; this is a string')],
    ]);
  });
});
