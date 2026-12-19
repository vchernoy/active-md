import { expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

it('reports a quoted closing bracket that leaves a conditional as prose', () => {
  const block = ':::when[r == "a]b"]\nvisible\n:::';
  const calc = '```calc\nr = "a]b"\nok = r == "a]b"\n```\n\n';
  expect(renderActive(calc + block).messages).toMatchObject([{ line: 6, column: 1, severity: 'error', message: expect.stringContaining('Malformed when') }]);
  expect(renderActive(calc + block.replace('r == "a]b"', 'ok')).messages).toEqual([]);
  expect(renderActive('```markdown\n' + block + '\n```').messages).toEqual([]);
});

it('reports the first excess string once and still bounds every output', () => {
  const source = '```calc\ns = "' + 'a'.repeat(4096) + '"\n```\n\n' + ':value[s]\n\n'.repeat(70);
  const { messages, html } = renderActive(source);
  expect(messages).toMatchObject([{ line: 133, message: 'document exceeds 256 KiB of Calc text' }]);
  expect(html.match(/class="active-value active-error/g)).toHaveLength(6);
});

const calc = '```calc\nx = 1\nr = "a"\n```\n\n';
const errors = (body: string) => renderActive(calc + body + '\n').messages.map(m => `${m.line}:${m.column} ${m.severity} ${m.message}`);

it('reports every :::when opener that Markdown left as paragraph text', () => {
  const string = 'error Malformed when condition. Move the string comparison to a named Calc value and use :::when[name].';
  const other = 'error Malformed when opener, so its content is always shown. Check the brackets of the condition and the attributes after it.';
  // The bracket is in the second literal, the label never closes, or the opener follows a paragraph line.
  expect(errors(':::when[r == "a" or r == "]"]\nshown\n:::')).toEqual([`6:1 ${string}`]);
  expect(errors(':::when[r == "a[b"]\nshown\n:::')).toEqual([`6:1 ${string}`]);
  expect(errors('Intro\n:::when[r == "a]b"]\nshown\n:::')).toEqual([`7:1 ${string}`]);
  expect(errors('Intro  \n:::when[r == "a]b"]\nshown\n:::')).toEqual([`7:1 ${string}`]);
  expect(errors('> :::when[r == "a]b"]\n> shown\n> :::')).toEqual([`6:3 ${string}`]);
  expect(errors('> Intro\n> :::when[r == "a]b"]\n> shown')).toEqual([`7:3 ${string}`]);
  expect(errors(':::when[x] and more\nshown\n:::')).toEqual([`6:1 ${other}`]);
  expect(errors(':::when{.a}}\nshown\n:::')).toEqual([`6:1 ${other}`]);
  // An attribute hint already says what to fix.
  expect(errors(':::when[x]{.a b=1"c}\nshown\n:::')).toEqual([expect.stringContaining('`b=1"c` contains a character')]);
  expect(errors(':::when[x]{.a b="c"d}\nshown\n:::')).toEqual([expect.stringContaining('`b="c"` ends at the second "')]);
  // Balanced brackets in a literal, an escaped opener and code are fine.
  expect(errors(':::when[r == "a[b]"]\nhidden\n:::')).toEqual([]);
  expect(errors('\\:::when[r == "a]b"]')).toEqual([]);
  expect(errors('Write `:::when[r == "a]b"]` or *:::when[x] y*.')).toEqual([]);
});

it('explains a :value label that a bracket inside a string literal cut short', () => {
  const message = 'error a [ or ] inside a string literal breaks the :value label; define the text as a named Calc value and use :value[name]';
  expect(errors('Text :value[if x then "a]" else "b"] end')).toEqual([`6:6 ${message}`]);
  expect(errors('Text :value[if x then "a[" else "b"] end')).toEqual([`6:6 ${message}`]);
  expect(errors('Text :value["abc] end')).toEqual(['6:6 error unterminated string literal']);
  expect(errors('Text :value[if x then "a[b]" else "c"] end')).toEqual([]);
  expect(renderActive(calc + 'Text :value[if x then "a[b]" else "c"] end').html).toContain('>a[b]</output>');
});

it('reports a quoted attribute value that holds its own quote', () => {
  expect(errors('Text :value[r]{good="r == "a""} end')).toEqual([
    '6:16 error `good="r == "` ends at the second ", so the attributes are not read. Put the value in the other quotes, `good=\'…\'`, or define the text in a calc block and use its name.',
  ]);
  expect(errors('::button[Go]{apply="{x: "a"}"}')).toEqual([expect.stringContaining('`apply="{x: "` ends at the second "')]);
  expect(errors("Text :value[r]{good='r == \"it's\"'} end")).toEqual([expect.stringContaining("ends at the second '")]);
  // The other quote, a character reference, and brackets or braces inside a quoted value all work.
  expect(errors('Text :value[r]{good=\'r == "a"\'} end')).toEqual([]);
  expect(errors('Text :value[r]{good="r == &quot;a&quot;"} end')).toEqual([]);
  expect(errors('Text :value[x]{good=\'r == "a]" or r == "}"\'} end')).toEqual([]);
});

it('reports one over-limit document once across tables and values', () => {
  const big = '```calc\ns = "' + 'x'.repeat(4000) + '"\nrows = for i in range(1, 40) do {id: i, t: s}\n```\n\n';
  const table = (n: number) => `:::table[T${n}]{rows=rows limit=40}\n::col[A]{value=row.t}\n:::`;
  const { messages, html } = renderActive(big + [table(1), table(2), table(3), ':value[s]'].join('\n\n') + '\n');
  expect(messages).toMatchObject([{ line: 11, message: 'table "T2", column "A" (row 26): document exceeds 256 KiB of Calc text' }]);
  expect(html.match(/active-text-limit/g)!.length).toBeGreaterThan(40);
});

it('looks past a :value only when its label failed (#595)', () => {
  // Many valid values on one line: none needs the look-ahead, whatever follows them.
  const { messages } = renderActive('```calc\nx = 1\n```\n\n' + ':value[x] '.repeat(2000) + '"]" [ "\n');
  expect(messages).toEqual([]);
});

it('an attribute hint on another line does not hide a failed when opener (#595)', () => {
  const found = errors(':::when[x] and more\nshown\n::button[Go]{apply="{x: "a"}"}\n:::');
  expect(found.filter(m => m.includes('Malformed when opener'))).toHaveLength(1);
  expect(found.filter(m => m.includes('ends at the second'))).toHaveLength(1);
});
