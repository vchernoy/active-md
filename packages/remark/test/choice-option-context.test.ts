import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderActive } from '../src/index.js';

it.each([
  ['select', '0 in [0, 1]'], ['radio', '0 in [0, 1]'],
  ['checkbox', '[0] in 0..1'], ['select', '"0" in ["0", "1"]'],
])('shares the title/option label budget and scoped values for %s input %s', (kind, input) => {
  const source = '```calc\ninput x = ' + input + '\n```\n\n'
    + `:::${kind}[${'{{7}}'.repeat(128)}]{input=x}\n`
    + `::option[${'{{value}}'.repeat(128)}]{value=0}\n::option[{{value}}]{value=1}\n:::`;
  const result = renderActive(source);
  expect(result.messages).toEqual([{
    line: 7, column: 1, severity: 'error', message: 'control label: document exceeds 256 label expressions',
  }]);
  const document = new JSDOM(result.html).window.document;
  expect(document.querySelector('option, fieldset > label')?.textContent).toBe('0'.repeat(128));
});
