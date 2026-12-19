import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderActive } from '../src/index.js';

const calc = (source: string) => '```calc\n' + source + '\n```\n\n';
const header = calc('input ticker = "001" in string[1..5]');

it('renders literal text safely with inline and standalone labels', () => {
  const value = ' "><img src=x onerror=alert(1)> ';
  const { html, messages } = renderActive(calc('input ticker = ' + JSON.stringify(value))
    + ':edit[Inline]{input=ticker}\n\n::edit[Standalone]{input=ticker help="Use code"}');
  expect(messages).toEqual([]);
  const doc = new JSDOM(html).window.document;
  const edits = [...doc.querySelectorAll<HTMLInputElement>('input[type=text]')];
  expect(edits.map(e => e.value)).toEqual([value, value]);
  expect(doc.querySelector('img, [role=spinbutton], [step], [data-active-format]')).toBeNull();
  expect(edits.map(e => e.getAttribute('aria-label'))).toEqual(['Inline', 'Standalone']);
  expect(doc.querySelector('.active-input-label')?.textContent).toBe('Standalone');
  expect(edits[1]?.getAttribute('aria-description')).toBe('Use code');
});

it.each(['min=1', 'max=5', 'step=1', 'format=int'])('rejects numeric %s on a text edit', attr => {
  const { html, messages } = renderActive(header + '::edit{input=ticker ' + attr + '}');
  expect(messages).toMatchObject([{ line: 5, column: 1, message: expect.stringContaining('require a number') }]);
  expect(html).not.toContain('data-active-input=');
});

it.each([':slider{input=ticker}', ':input[ticker]'])('rejects numeric-only %s', directive => {
  expect(renderActive(header + directive).messages[0]?.message).toContain('use :edit');
});

it('rejects closed string domains, multiline defaults, NUL and self-gating', () => {
  const edit = ':edit{input=ticker}';
  expect(renderActive(calc('input ticker = "A" in ["A","B"]') + edit).messages[0]?.message).toContain(':::radio');
  for (const value of ['a\nb', '\r', '\0']) {
    const source = calc('input ticker = ' + JSON.stringify(value));
    expect(renderActive(source + edit).messages[0]?.message).toContain('single line');
  }
  expect(renderActive(header + ':::when[ticker == "001"]\n' + edit + '\n:::').messages[0]?.message).toContain('only control');
  expect(renderActive(header + `:edit{input=ticker disabled='ticker == "001"'}`).messages[0]?.message).toContain('own input');
});

it('bounds repeated string edits independently of their initial lengths', () => {
  const result = renderActive(header + Array(65).fill(':edit{input=ticker}').join(' '));
  expect(result.messages.map(m => m.message)).toEqual(['too many text edits (limit 64)']);
  expect(result.html.match(/data-active-input=/g)).toHaveLength(64);
});
