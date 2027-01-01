import { JSDOM } from 'jsdom';
import { expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

const calc = (value: string) => '```calc\ninput x = ' + value + '\n```\n\n';
const group = (kind: string, values: string[], attrs = '') =>
  `:::${kind}[Choice]{input=x${attrs}}\n` +
  values.map(v => `::option[Pick {{value}}]{value="${v}"}`).join('\n') + '\n:::\n';

it('renders the same literal values in a radio group and a native list box, including empty and padded strings', () => {
  const values = ['001', '1', '', ' VOO ', '😊'];
  const result = renderActive(calc('"001"') + group('radio', values) + '\n' + group('select', [...values].reverse(), ' size=3'));
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  const select = doc.querySelector('select')!;
  expect(select.size).toBe(3);
  expect(select.value).toBe('001');
  expect([...select.options].map(o => o.value)).toEqual([...values].reverse());
  expect([...doc.querySelectorAll<HTMLInputElement>('input')].map(i => [i.value, i.checked]))
    .toEqual(values.map(v => [v, v === '001']));
});

it('uses decoded option text without interpolating or executing it again', () => {
  const value = '<img src=x onerror=bad>{{1 + 2}} & "';
  const result = renderActive(calc(JSON.stringify(value)) + group('select', ['&lt;img src=x onerror=bad&gt;{{1 + 2}} &amp; &quot;']));
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  expect(doc.querySelector('option')?.textContent).toBe('Pick ' + value);
  expect(doc.querySelector('select')?.value).toBe(value);
  expect(doc.querySelector('img,[onerror]')).toBeNull();
});

it('shares an ordered set of selected strings between checkbox and multiple select, leaving visual order alone', () => {
  const values = ['VOO', 'SPY', 'SPYM'];
  const result = renderActive(calc('["VOO","SPY"] in ["SPY","VOO","SPYM"]') +
    ':value[x[0]]\n\n' + group('checkbox', values) + '\n' + group('select', values, ' multiple size=3'));
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  expect(doc.querySelector('output')?.textContent).toBe('SPY');
  expect([...doc.querySelectorAll<HTMLInputElement>('input')].map(i => [i.value, i.checked]))
    .toEqual([['VOO', true], ['SPY', true], ['SPYM', false]]);
  expect([...doc.querySelector('select')!.selectedOptions].map(o => o.value)).toEqual(['VOO', 'SPY']);
});

it.each<[value: string, control: string, message: string, line?: number]>([
  ['"x"', group('radio', ['x', 'x']), 'unique', 7],
  ['"x"', group('select', ['X']), 'default'],
  ['"x" in ["x", "y"]', group('radio', ['x', 'Y']), 'not in the calc domain', 7],
  ['"x" in string[1]', group('select', ['x', 'yy']), 'string length', 7],
  ['[] in array of string[1]', group('checkbox', ['😊', 'xx']), 'string length', 7],
  ['[] in ["x", "y"]', group('select', ['y', 'X'], ' multiple'), 'not in the calc domain', 7],
  ['["x"]', group('checkbox', ['X']), 'is missing'],
  ['"x"', group('radio', ['x', 'a'.repeat(4097)]), '4096', 7],
  ['"x"', group('select', ['x', 'a&#10;b']), 'single-line', 7],
])('reports invalid string options at the option, or at the container (%#)', (value, control, message, line = 5) => {
  const result = renderActive(calc(value) + control);
  expect(result.messages).toEqual([expect.objectContaining({ severity: 'error', line, column: 1, message: expect.stringContaining(message) })]);
  expect(result.html).not.toMatch(/<select|<fieldset/);
});

it('warns for omitted choices and rejects peers that disagree on literal values', () => {
  const result = renderActive(calc('"x" in ["x", "1", "01"]') + group('select', ['x', '1']) + '\n' + group('radio', ['x', '01']));
  expect(result.messages[0]?.message).toContain('offers no option for ["01"]');
  expect(result.messages.some(m => m.message.includes('same option values'))).toBe(true);
});

it('rejects duplicate selection defaults at the duplicate member', () => {
  const result = renderActive(calc('["x","x"]') + group('checkbox', ['x']));
  expect(result.messages).toEqual([expect.objectContaining({ line: 2, column: 16, message: expect.stringContaining('more than once') })]);
});

it('does not let a question depend on string controls while quiz snapshots only carry numbers', () => {
  const quiz = '::::question{type=number}\n' + group('select', ['x']) + '\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  const result = renderActive(calc('"x"') + quiz, { quizManifest: true });
  expect(result.messages[0]?.message).toContain('quizzes can\'t read the string input "x"');
  expect(result.quiz).toBeUndefined();
});

it('keeps a string option distinct from a global number called value', () => {
  const doc = calc('"X"\nvalue = 10');
  const select = group('select', ['X']);
  expect(renderActive(doc + select.replace('{{value}}', '{{value | int}}')).messages[0]?.message).toContain('numeric format');
  expect(renderActive(doc + select.replace('{{value}}', '{{value + 1}}')).messages[0]?.message).toContain('use {{value}} alone');
});
