import { expect, it } from 'vitest';
import { VFile } from 'vfile';
import { createProcessor, renderActive } from '../src/index.js';

const documents = {
  'a directive': ':value[1 + 2]\n',
  'a calc block, a control and a label': '```calc\ninput n = 2 in 0..9\nm = nope\n```\n\n:slider[N {{n}}]{input=n}\n\n:::when[n > 1]\n$x = {{n}}$ :value[n *]\n:::\n',
  'an error on the first line': ':value[nope] and :value[2 *]\r\n\r\n# Heading',
  'a table with an escaped pipe': '| a |\n|-|\n| :value[7]{format=int} \\| b |\n',
  'nesting past the limit': `${'> '.repeat(60)}a`,
  'nothing': '',
};

it.each(Object.entries(documents))('ignores a byte order mark before %s (#674)', (_, source) => {
  const plain = renderActive(source, { quizManifest: true });
  expect(renderActive(`\uFEFF${source}`, { quizManifest: true })).toEqual(plain);
  expect(renderActive(`\uFEFF\uFEFF${source}`, { quizManifest: true })).toEqual(plain);
});

it('gives the value and the positions of the text after the mark', () => {
  const { html, messages } = renderActive('\uFEFF:value[1 + 2] :value[nope]');
  expect(html).toContain('>3</output>');
  expect(messages.map(m => [m.line, m.column])).toEqual([[1, 15]]);
});

it('reads a file the same way, as text or as bytes', () => {
  for (const value of ['\uFEFF:value[1 + 2]', new TextEncoder().encode('\uFEFF:value[1 + 2]')])
    expect(String(createProcessor().processSync(new VFile({ value })))).toBe(renderActive(':value[1 + 2]').html);
});

it('keeps the character elsewhere', () => {
  expect(renderActive('a\uFEFFb\n\n\uFEFFc').html).toContain('a\uFEFFb');
});
