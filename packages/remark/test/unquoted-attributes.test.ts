import { expect, it } from 'vitest';
import { renderActive } from '../src/index.js';
import { unquoted } from '../src/attribute-problems.js';
import { warnUnquotedAttributes } from '../src/unquoted-attributes.js';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkDirective from 'remark-directive';
import { VFile } from 'vfile';

const calc = '```calc\ninput a = 3 in 0..10\ninput b = 5 in 0..10\ninput x = 1 in 0..10\n```\n\n';
const hints = (md: string) => renderActive(calc + md, { locale: 'en-US' }).messages
  .filter(m => m.message.includes('Put it in quotes:'))
  .map(m => [m.line, m.column, m.message]);

it.each([
  ['a chart child', ':::bars[T]\n::bar[X]{value=min(a, b)}\n:::\n', 8, 10, '`value=min(a, b)` has a space, so the attribute ends early. Put it in quotes: `value="min(a, b)"`'],
  ['a pie slice', ':::pie[T]\n::slice[X]{value=a + b}\n:::\n', 8, 12, 'Put it in quotes: `value="a + b"`'],
  ['an inline control', 'Pick :slider[S]{input=x max=a * 2} now\n', 7, 25, 'Put it in quotes: `max="a * 2"`'],
  ['a container', ':::bars[T]{max=a * 2}\n::bar[X]{value=a}\n:::\n', 7, 12, 'Put it in quotes: `max="a * 2"`'],
  ['a subtraction', ':::bars[T]\n::bar[X]{value=a - b}\n:::\n', 8, 10, 'Put it in quotes: `value="a - b"`'],
  ['a negative number', 'Pick :slider[S]{input=x max=a -1} now\n', 7, 25, 'Put it in quotes: `max="a -1"`'],
  ['spaces around =', ':::bars[T]\n::bar[X]{value = a + b}\n:::\n', 8, 10, 'Put it in quotes: `value="a + b"`'],
  ['a split number', 'v :value[x]{format=fixed 2}\n', 7, 13, 'Put it in quotes: `format="fixed 2"`'],
  ['a value with a double quote', ':::bars[T]\n::bar[X]{value=a "b c}\n:::\n', 8, 10, "Put it in quotes: `value='a \"b c'`"],
])('explains an unquoted value with spaces in %s', (_, md, line, column, message) => {
  const found = hints(md);
  expect(found).toHaveLength(1);
  expect(found[0]!.slice(0, 2)).toEqual([line, column]);
  expect(found[0]![2]).toContain(message);
});

it.each([
  ['quoted values', ':::bars[T]\n::bar[X]{value="min(a, b)"}\n::bar[Y]{value=\'a + b\' color=2}\n:::\n'],
  ['values without spaces', ':::bars[T]\n::bar[X]{value=min(a,b) color=2}\n:::\n'],
  ['inline code', 'Write `::bar[X]{value=a b}` like this.\n'],
  ['fenced code', '```markdown\n::bar[X]{value=a b}\n```\n'],
  ['an escaped colon', 'Not a directive: \\:bar{value=a b}\n'],
  ['a time of day', 'At 10:30{a=b + c} sharp.\n'],
  ['a space before a quoted value', 'Pick :slider[S]{input=x max= "2 * 3"} now\n'],
  ['an autolink', 'See <https://x.com/:id{a=b + c}> here\n'],
  ['a link label', 'See [:id{a=b + c}](https://x.com) here\n'],
  ['a link title', '[Help](https://example.org ":bar[X]{value=a + b}")\n'],
  ['a link URL', '<https://example.org/:bar{value=a+b}>\n'],
  ['boolean attributes after a value', 'Answer :answer[a]{tolerance=1e-3 relative}\n'],
])('says nothing about %s', (_, md) => {
  expect(hints(md)).toEqual([]);
});

it('keeps later attributes, classes and ids apart from the value', () => {
  expect(unquoted('value=a color=2')).toEqual([]);
  expect(unquoted('value=a .wide #x')).toEqual([]);
  expect(unquoted('value=a + b color=2')).toEqual([{ key: 'value', value: 'a + b', at: 0 }]);
  expect(unquoted('color=2 value=a + b')).toEqual([{ key: 'value', value: 'a + b', at: 8 }]);
  expect(unquoted('a=1 b=x * y z=2 c="d e"')).toEqual([{ key: 'b', value: 'x * y', at: 4 }]);
  // Bare words are boolean attributes, which the parser accepts.
  expect(unquoted('tolerance=1e-3 relative')).toEqual([]);
  expect(unquoted('a=b c')).toEqual([]);
  expect(unquoted('max= "2 * 3"')).toEqual([]);
  expect(unquoted('value= min(a, b)')).toEqual([{ key: 'value', value: 'min(a, b)', at: 0 }]);
  expect(unquoted('value="unterminated')).toEqual([]);
});

it('explains the attributes of an inline directive that parsed without them', () => {
  // The slider parses; its attribute block stays as text right after it.
  const found = hints('Pick :slider[S]{input=x max=a * 2} now\n');
  expect(found.map(f => f.slice(0, 2))).toEqual([[7, 25]]);
});

// Give each real Markdown parse its own normal test timeout. A combined test's five-second
// budget also counted all four parses, even though only this scanner's work is measured (#248).
it.each([
  ['unclosed attribute blocks', ':a{'.repeat(40_000)],
  ['many directive labels', ':a[x]'.repeat(30_000) + '{'],
  ['one long unquoted value', ':bar{value=' + 'a '.repeat(50_000) + '+}'],
  ['many attributes', ':bar{' + 'k=v '.repeat(30_000) + '}'],
])('stays linear on adversarial %s', (_, line) => {
  const source = line + '\n';
  const tree = unified().use(remarkParse).use(remarkDirective).parse(source);
  const file = new VFile(source);
  const started = performance.now();
  warnUnquotedAttributes(tree, file);
  expect(performance.now() - started).toBeLessThan(250);
});

it('reports two directives in one paragraph, and at most 50 hints per document', () => {
  expect(hints('A :value[x]{format=a + b} and :value[x]{format=c * d}\n').map(f => f.slice(0, 2))).toEqual([[7, 13], [7, 41]]);
  expect(hints(':v{x=1 + 2} '.repeat(200) + '\n')).toHaveLength(50);
});

it('positions hints in blockquotes, lists and with CRLF line endings', () => {
  expect(hints('> Pick :slider[S]{input=x max=a * 2}\n').map(f => f.slice(0, 2))).toEqual([[7, 27]]);
  expect(hints('- Pick :slider[S]{input=x max=a * 2}\n').map(f => f.slice(0, 2))).toEqual([[7, 27]]);
  const crlf = renderActive(calc.replace(/\n/g, '\r\n') + 'Pick :slider[S]{input=x max=a * 2}\r\n').messages.filter(m => m.message.includes('has a space'));
  expect(crlf.map(m => [m.line, m.column])).toEqual([[7, 25]]);
});

it('reports a directive inside another directive\'s label once', () => {
  expect(hints(':::bars[Total :value[x]{format=a - b}]\n::bar[X]{value=a}\n:::\n').map(f => f.slice(0, 2))).toEqual([[7, 25]]);
});

it.each(['if(a<b,1,2)', 'a>b', 'a>=b', 'a=b', 'a"b', "a'b", 'a`b'])('explains forbidden characters in unquoted %s', (value) => {
  const found = hints(`:::bars[T]\n::bar[X]{value=${value}}\n:::\n`);
  expect(found).toHaveLength(1);
  expect(found[0]!.slice(0, 2)).toEqual([8, 10]);
  expect(found[0]![2]).toContain('contains a character that is not allowed in an unquoted attribute');
  const quote = value.includes('"') ? "'" : '"';
  expect(found[0]![2]).toContain(`value=${quote}${value}${quote}`);
});

it('keeps quoted operators valid and literal contexts excluded', () => {
  expect(hints(':::bars[T]\n::bar[X]{value="if(a<b,1,2)"}\n::bar[Y]{value="a>=b"}\n:::\n')).toEqual([]);
  expect(hints('`::bar[X]{value=a>=b}` and [Help](https://example.org ":bar[X]{value=a>=b}")')).toEqual([]);
  expect(hints('v :value[x]{format=a>=b}\n').map(f => f.slice(0, 2))).toEqual([[7, 13]]);
  expect(unquoted('value=a>=b color=2')).toEqual([{ key: 'value', value: 'a>=b', at: 0 }]);
});

it('quotes a value containing both quote characters without ending the suggested attribute', () => {
  expect(hints('::bar[X]{value=a"b\'c}\n')[0]![2]).toContain("value='a\"b&#39;c'");
});

it('preserves character references when applying the suggested quoted attribute', () => {
  const source = ':::bars[T]\n::bar[X]{value=if(a&lt;b,1,2)>0}\n:::\n';
  const message = hints(source)[0]![2] as string;
  const suggested = message.match(/Put it in quotes: `([^`]+)`/)![1]!;
  expect(suggested).toBe('value="if(a&lt;b,1,2)>0"');
  const fixed = source.replace('value=if(a&lt;b,1,2)>0', suggested);
  expect(renderActive(calc + fixed, { locale: 'en-US' }).messages).toEqual([]);
});

it.each([
  // #217: an unquoted Calc block arrives cut at its first `}`; the hint quotes the whole block.
  ['a one-number block', 'Pick :slider[S]{input=x min=0 max={1}} now\n', 'Put it in quotes: `max="{1}"`'],
  ['a block with spaces', 'Pick :slider[S]{input=x min=0 max={ u = 10; u * 100 }} now\n', 'Put it in quotes: `max="{ u = 10; u * 100 }"`'],
  ['a block before another attribute', 'Pick :slider[S]{input=x min=0 max={u=10;u*100} step=1} now\n', 'Put it in quotes: `max="{u=10;u*100}"`'],
])('explains an unquoted Calc block in %s', (_, md, message) => {
  const found = hints(md);
  expect(found).toHaveLength(1);
  expect(found[0]![2]).toContain(message);
  expect(found[0]![2]).toContain('not allowed in an unquoted attribute');
});

it('has no quoting hint for a quoted Calc block', () => {
  expect(hints('Pick :slider[S]{input=x min=0 max="{ u = 10; u * 100 }"} now\n')).toEqual([]);
});
