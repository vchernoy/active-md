import { expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

const calc = '```calc\ninput rate = 8 in 0..100\ninput share = 0.25 in 0..1\n```\n\n';

it('keeps the built-in slider number by default', () => {
  const result = renderActive(calc + ':slider{input=rate}');
  expect(result.messages).toEqual([]);
  expect(result.html).toMatch(/<output class="active-value" data-active-value="rate" aria-live="polite">8<\/output>/);
});

it('hides the built-in number with output=none, in inline and standalone sliders', () => {
  for (const directive of [':slider[Rate]{input=rate output=none}', '::slider[Rate]{input=rate output=none}']) {
    const result = renderActive(calc + directive + '\n\nRate: :value[rate]{format=fixed:1}%');
    expect(result.messages).toEqual([]);
    expect(result.html).toContain('type="range"');
    expect(result.html.match(/<output/g)).toHaveLength(1);
    expect(result.html).toContain('data-active-format="fixed:1"');
  }
});

it('formats the built-in number with the :value format specs', () => {
  const result = renderActive(calc + ':slider{input=share format=percent:0} :slider{input=rate format=fixed:2}');
  expect(result.messages).toEqual([]);
  expect(result.html).toContain('data-active-value="share" data-active-format="percent:0" aria-live="polite">25%</output>');
  expect(result.html).toContain('data-active-value="rate" data-active-format="fixed:2" aria-live="polite">8.00</output>');
});

it.each([
  [':slider{input=rate output=yes}', 'unknown output'],
  [':slider{input=rate format=money}', 'unknown format'],
  [':slider{input=rate output=none format=int}', 'no effect'],
  [':edit{input=rate output=none}', 'edit accepts only'],
  [':edit{input=rate format=percent}', 'format=int or format=fixed:N'],
])('reports positioned errors for %s', (directive, text) => {
  const result = renderActive(calc + directive);
  expect(result.messages).toHaveLength(1);
  expect(result.messages[0]).toMatchObject({ line: 6, column: 1 });
  expect(result.messages[0]!.message).toContain(text);
  expect(result.html).not.toContain('data-active-input=');
});

it('leaves legacy :input sliders unchanged', () => {
  const result = renderActive(calc + ':input[rate]{widget=slider}');
  expect(result.html).toContain('data-active-value="rate" aria-live="polite">8</output>');
});
