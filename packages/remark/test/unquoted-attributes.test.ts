import { expect, it } from 'vitest';
import { renderActive } from '../src/index.js';
import { unquoted } from '../src/unquoted-attributes.js';

const calc = '```calc\ninput a = 3 in 0..10\ninput b = 5 in 0..10\ninput x = 1 in 0..10\n```\n\n';
const hints = (md: string) => renderActive(calc + md, { locale: 'en-US' }).messages
  .filter(m => m.message.includes('has a space'))
  .map(m => [m.line, m.column, m.message]);

it.each([
  ['a chart child', ':::bars[T]\n::bar[X]{value=min(a, b)}\n:::\n', 8, 10, '`value=min(a, b)` has a space, so the attribute ends early. Put it in quotes: `value="min(a, b)"`'],
  ['a pie slice', ':::pie[T]\n::slice[X]{value=a + b}\n:::\n', 8, 12, 'Put it in quotes: `value="a + b"`'],
  ['an inline control', 'Pick :slider[S]{input=x max=a * 2} now\n', 7, 25, 'Put it in quotes: `max="a * 2"`'],
  ['a container', ':::bars[T]{max=a * 2}\n::bar[X]{value=a}\n:::\n', 7, 12, 'Put it in quotes: `max="a * 2"`'],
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
  expect(unquoted('format=fixed 2')).toEqual([]);
  expect(unquoted('value="unterminated')).toEqual([]);
});
