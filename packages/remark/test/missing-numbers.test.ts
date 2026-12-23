import { renderActive } from '@vchernoy/remark-active';
import { describe, expect, it } from 'vitest';

/** A missing number (#547) has no display yet: wherever a page would show or decide on one, it is a positioned error. */

// Lines 1–6; a document's first directive is on line 8.
const calc = `\`\`\`calc
input n = 0 in 0..3
input y = 5 in 0..10
x = if n == 0 then none else n
rows = for i in range(1, 3) do { i: i, v: if i == n then none else i }
\`\`\`

`;
const render = (body: string) => {
  const { html, messages } = renderActive(calc + body, { locale: 'en-US' });
  return { html, messages: messages.map(m => `${m.severity} ${m.line}:${m.column} ${m.message}`) };
};
const NEEDED = '"x" can be missing, and a value is needed here; use x ?? 0, or test isNone(x) first';
const ROW = '"row.v" can be missing, and a value is needed here; use row.v ?? 0, or test isNone(row.v) first';

describe('a number that can be missing', () => {
  it.each([
    ['a value', 'A :value[x]', `8:3 ${NEEDED}`],
    ['a formula', '$a = {{x}}$', `8:1 in {{x}}: ${NEEDED}`],
    ['a tone', ':value[y]{good="x > 1"}', `8:1 value good: "x" can be missing, and ">" can't compare a missing number; use x ?? 0, or test isNone(x) first`],
    ['a condition', ':::when[x]\ntext\n:::', `8:1 in :::when[x]: ${NEEDED}`],
    ['an action', '::button[Go]{apply="{y: x}"}', '8:1 apply: "x" can be missing, and the input "y" needs a value; use x ?? 0, or test isNone(x) first'],
    ['a slice', ':::pie[P]\n::slice[A]{value=x}\n:::', `8:1 slice "A": ${NEEDED}`],
    ['a bar', ':::bars[B]\n::bar[A]{value=x}\n:::', `8:1 bar "A": ${NEEDED}`],
    ['a table column', ':::table[T]{rows=rows limit=5}\n::col[I]{value=row.i}\n::col[V]{value=row.v}\n:::', `10:1 table "T", column "V": ${ROW}`],
    ['a line', ':::line[L]{rows=rows limit=5 x=row.i}\n::series[S]{value=row.v}\n:::', `9:1 line "L", series "S": ${ROW}`],
    ['a meter', '::meter[M]{value=x min=0 max=3}', `8:1 meter value: ${NEEDED}`],
  ])('is an error in %s', (_name, body, message) => {
    const { html, messages } = render(body);
    expect(messages).toEqual([`error ${message}`]);
    expect(html).not.toMatch(/\bNaN\b|\bnull\b|\bundefined\b|\[object/);
  });

  it('renders everywhere once the page says what to show', () => {
    const { html, messages } = render(`A :value[x ?? 7] $a = {{x ?? 8}}$

:::when[isNone(x)]
No data yet.
:::

:::table[T]{rows=rows limit=5}
::col[I]{value=row.i}
::col[V]{value="row.v ?? 0"}
:::
`);
    expect(messages).toEqual([]);
    expect(html).toContain('data-active-value="x ?? 7" aria-live="polite">7<');
    expect(html).toMatch(/data-active-when="isNone\(x\)"[^>]*><p>No data yet\./);
  });

  it('reports a decision in a calc block at its line in the document', () => {
    const { messages } = renderActive('Text.\n\n```calc\nx = none\ny = x > 1\n```\n');
    expect(messages.map(m => [m.severity, m.line, m.column, m.message])).toEqual([['error', 5, 5, `"x" can be missing, and ">" can't compare a missing number; use x ?? 0, or test isNone(x) first`]]);
  });
});
