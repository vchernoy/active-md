import { renderActive } from '@vchernoy/remark-active';
import { JSDOM } from 'jsdom';
import { expect, it } from 'vitest';
import { MAX_TABLE_CELLS, StringOutput, generatedTable, toneCells } from '../src/generator.js';

/** Tone on the columns of a generated table: good= and bad= on ::col, evaluated per row (#605), as on :value (#170). */

// The calc block is lines 1–6, so a document's first directive is on line 8 and its first column on line 9.
const calc = `\`\`\`calc
input least = 0 in -10..10
input off = 0 in 0..1
items = [{name: "Pay", v: 5, status: "ok"}, {name: "Rent", v: -3, status: "late"}, {name: "Rounding", v: 0, status: "ok"}]
bonus = 1
\`\`\`

`;
const render = (body: string) => {
  const result = renderActive(calc + body, { locale: 'en-US' });
  return { doc: new JSDOM(result.html).window.document, messages: result.messages.map(m => [m.line, m.column, m.severity, m.message]) };
};
const table = (cols: string, attrs = '') => `:::table[Items]{rows=items limit=3${attrs}}\n${cols}\n:::\n`;
const classes = (doc: Document) => [...doc.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(c => c.className));
const G = 'active-tone-good', B = 'active-tone-bad';

it('colors each cell by its own row; bad wins, and other columns and the text are unchanged', () => {
  const { doc, messages } = render(table('::col[Item]{value=row.name}\n::col[Net]{value=row.v prefix="$" good="row.v >= least" bad="row.v < least or row.v == 0"}\n::col[Bare]{value=row.v}'));
  expect(messages).toEqual([]);
  expect(classes(doc)).toEqual([['', G, ''], ['', B, ''], ['', B, '']]);
  expect([...doc.querySelectorAll('tbody td:nth-child(2)')].map(td => td.textContent)).toEqual(['$5', '-$3', '$0']);
  const head = doc.querySelectorAll('thead th')[1]!;
  expect([head.getAttribute('data-active-cell-good'), head.getAttribute('data-active-cell-bad')]).toEqual(['row.v >= least', 'row.v < least or row.v == 0']);
  // The conditions sit on the header, but only the cells have a tone.
  expect(head.className).toBe('');
});

it('works on a string column and the row header, with one condition, and with sorted rows', () => {
  const { doc, messages } = render(table('::col[Status]{value=row.status good=\'row.status == "ok"\'}\n::col[Net]{value=row.v bad="row.v < 0"}', ' sortBy=row.v'));
  expect(messages).toEqual([]);
  expect([...doc.querySelectorAll('tbody tr')].map(tr => tr.textContent)).toEqual(['late-3', 'ok0', 'ok5']);
  expect(classes(doc)).toEqual([['', B], [G, ''], [G, '']]);
  expect(doc.querySelector('tbody tr:last-child th')!.outerHTML).toBe(`<th dir="auto" scope="row" class="${G}">ok</th>`);
});

it('gives no tone for an error in either condition or in the cell, and reports each once, at the column', () => {
  const { doc, messages } = render(table('::col[A]{value=row.v good="1 / row.v > 0" bad="row.v < 1"}\n::col[B]{value="1 / row.v" good=1}'));
  expect(messages).toEqual([
    [9, 1, 'error', 'table "Items", column "A" good (row 3): division by zero'],
    [10, 1, 'error', 'table "Items", column "B" (row 3): division by zero'],
  ]);
  expect(classes(doc)).toEqual([[G, G], [B, G], ['', 'active-error']]);
});

it('keeps the table when a condition does not compile, without a tone, and says so once', () => {
  const { doc, messages } = render(table('::col[A]{value=row.v good=row.nope bad="row.v < 0"}\n::col[B]{value=row.v good=row.name}'));
  expect(messages).toEqual([
    [9, 1, 'error', expect.stringMatching(/^table "Items", column "A" good: .*nope/)],
    [10, 1, 'error', expect.stringMatching(/^table "Items", column "B" good: a number is needed here/)],
  ]);
  expect(classes(doc)).toEqual([['', ''], ['', ''], ['', '']]);
  // A column's own problem still replaces the table, and is the only one named.
  expect(render(table('::col[A]{value=row.none good=row.nope}')).messages).toEqual([[9, 1, 'error', expect.stringMatching(/^table "Items", column "A": .*none/)]]);
  expect(render(table('::col[A]{value=row.v good=" "}')).messages).toEqual([[9, 1, 'error', 'column "A": good needs a calc expression over row']]);
});

it('evaluates nothing in a hidden branch, and refuses tone outside a table column', () => {
  const { doc, messages } = render(`::::when[off]\n${table('::col[A]{value=row.v good="1 / 0"}')}::::\n`);
  expect(messages).toEqual([]);
  expect(doc.querySelector('thead th')!.getAttribute('data-active-cell-good')).toBe('1 / 0');
  expect(render(':::bars[T]{rows=items limit=3}\n::bar[A]{value=row.v good=1}\n:::\n').messages).toHaveLength(1);
});

it('counts each condition toward the document\'s table cells', () => {
  // 200 rows × (4 values + 1 condition) = 1,000 cells: four such tables fit, a fifth does not.
  const one = ':::table[T]{from=1 next="row + 1" limit=200}\n::col[A]{value=row good="row > 1"}\n::col[B]{value=row}\n::col[C]{value=row}\n::col[D]{value=row}\n:::\n\n';
  expect(MAX_TABLE_CELLS).toBe(4000);
  expect(render(one.repeat(4)).messages).toEqual([]);
  expect(render(one.repeat(5)).messages).toEqual([[36, 1, 'error', expect.stringContaining('(this table can show 1000)')]]);
});

it('builds tones from the cells after the columns, and leaves the sort key last', () => {
  const tones = [undefined, { good: 'g', bad: 'b' }, { good: 'h' }];
  expect(toneCells(tones)).toEqual(['b', 'g', 'h']);
  const value = (v: number) => ({ kind: 'value' as const, value: v });
  const t = generatedTable({ count: 2, shown: [0, 4], cells: [
    [value(1), value(2), value(3), value(0), value(1), value(1), value(9)],
    [value(4), value(5), value(6), { kind: 'error', message: 'x' }, value(1), value(0), value(8)],
  ], end: { kind: 'done' } }, [], 'en-US', 5, false, 'asc', new StringOutput(), undefined, undefined, tones);
  expect(t.rows.map(r => r.children!.map(c => { const { props, children } = c as { props: { className?: string[] }; children: string[] }; return [children[0], ...(props.className ?? [])]; }))).toEqual([
    [['4'], ['5'], ['6']], [['1'], ['2', G], ['3', G]],
  ]);
  expect(t.errors).toEqual([{ column: 1, row: 4, message: 'x', tone: 'bad' }]);
});
