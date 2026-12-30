import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderActive } from '../src/index.js';

it.each([
  ['select', true], ['select', false], ['radio', true], ['radio', false],
] as const)('keeps %s domains shared with numeric peer validation (choice first: %s)', (kind, first) => {
  const calc = '```calc\ninput x = 0 in 0..10\n```\n\n';
  const choice = `:::${kind}[Plan]{input=x}\n::option[Zero]{value=0}\n::option[Ten]{value=10}\n:::`;
  const numeric = '::edit[Amount]{input=x max=5}';
  const result = renderActive(calc + (first ? `${choice}\n\n${numeric}` : `${numeric}\n\n${choice}`));
  expect(result.messages).toEqual([{
    line: first ? 5 : 7, column: 1, severity: 'error',
    message: `${kind} options must fit the range of numeric controls sharing its input`,
  }]);
  const document = new JSDOM(result.html).window.document;
  expect(document.querySelector('select, input[type=radio]')).toBeNull();
  expect(document.querySelector('input[data-active-input=x]')?.getAttribute('max')).toBe('5');
});
