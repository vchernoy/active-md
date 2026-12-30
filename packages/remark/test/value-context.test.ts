import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderActive } from '../src/index.js';
import { STRING_OUTPUT_LIMIT } from '../src/generator.js';

it.each([true, false])('shares the displayed-text quota with control labels (value first: %s)', first => {
  const unit = 'x'.repeat(4096);
  const calc = '```calc\nunit = "' + unit + '"\ninput n = 1\n```\n\n';
  const value = ':value[unit]';
  const label = `::edit[${'{{unit}}'.repeat(64)}]{input=n}`;
  const result = renderActive(calc + (first ? `${value}\n\n${label}` : `${label}\n\n${value}`));
  expect(result.messages).toEqual([expect.objectContaining({
    line: 8, column: 1, severity: 'error', message: expect.stringContaining(STRING_OUTPUT_LIMIT),
  })]);
  const document = new JSDOM(result.html).window.document;
  expect(document.querySelector('output')?.textContent).toBe(first ? unit : `⚠ ${STRING_OUTPUT_LIMIT}`);
});
