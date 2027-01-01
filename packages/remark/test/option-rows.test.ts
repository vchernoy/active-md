import { JSDOM } from 'jsdom';
import { expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

const calc = (text: string) => '```calc\n' + text + '\n```\n\n';
const funds = 'funds = [{ticker: "001", id: 1, name: "A"}, {ticker: "1", id: 2, name: "B"}]';
const template = '::option{value=row.ticker label=row.name}';
const select = ':::select[Fund]{input=fund options=funds}\n' + template + '\n:::\n';
const checkbox = select.replace('select', 'checkbox');
const single = calc(funds + '\ninput fund = "001" in ["1","001"]');

it('renders plain-text template labels once and preserves exact values in select and radio', () => {
  const source = single.replace('"A"', '"<img src=x onerror=bad> {{1+1}} **hi**"');
  const result = renderActive(source + select + '\n' + select.replace('select', 'radio'));
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  expect(doc.querySelector('select')?.value).toBe('001');
  expect(doc.querySelector('option')?.textContent).toBe('<img src=x onerror=bad> {{1+1}} **hi**');
  expect(doc.querySelector('fieldset label')?.textContent).toBe(doc.querySelector('option')?.textContent);
  expect(doc.querySelector('img,[onerror],strong')).toBeNull();
  expect([...doc.querySelectorAll<HTMLInputElement>('input')].map(o => [o.value, o.checked])).toEqual([['001', true], ['1', false]]);
});

it('supports checkbox sets and multiple selects from a numeric field', () => {
  const source = calc(funds + '\ninput fund = [2] in [1,2]');
  const result = renderActive(source + (checkbox + '\n' + select.replace('input=fund', 'input=fund multiple size=2')).replaceAll('row.ticker', 'row.id'));
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  expect([...doc.querySelectorAll<HTMLInputElement>('input')].map(o => [o.value, o.checked])).toEqual([['1', false], ['2', true]]);
  expect([...doc.querySelector('select')!.selectedOptions].map(o => o.value)).toEqual(['2']);
});

it.each([
  [select.replace(template, '::option[Static]{value=001}'), 7],
  [select.replace(template, '::option[Label]{value=row.ticker label=row.name}'), 7],
  [select.replace(template, template + '\n' + template), 6],
  [select.replace(template, template + '\n::option[Static]{value=1}'), 6],
  [select.replace('row.name', 'row.missing'), 7],
  [select.replace('row.ticker', 'row.id'), 7],
  [select.replace('row.name', 'row.id'), 7],
  [select.replace('row.ticker', '"row.id + 1"'), 7],
  [select.replace('row.name', 'row.name extra=yes'), 7],
  [select.replace('options=funds', 'options=""'), 6],
  [select.replace('options=funds', 'options=unknown'), 6],
])('never falls back to static choices for malformed options= (%#)', (control, line) => {
  const result = renderActive(single + control);
  expect(result.messages).toEqual([expect.objectContaining({ severity: 'error', line, column: 1 })]);
  expect(result.html).not.toContain('<select');
});

it.each([
  'input funds = [{ticker:"001", name:"a"}]',
  'input x = "a"\nfunds = [{ticker:"001", name:x}]',
  'input x = 2\nfn f(y) x + y\na = f(2)\nfunds = [{ticker:"001", name:"a", other:a}]',
  'input x = {v:[2]}\na = sum(x.v)\nfunds = [{ticker:"001", name:"a", other:a}]',
  'input x = 1\nfunds = if x then [{ticker:"001", name:"a"}] else [{ticker:"1", name:"b"}]',
])('rejects direct and indirect dependencies on input state (%#)', text => {
  const result = renderActive(calc(text + '\ninput fund = "001"') + select);
  expect(result.messages[0]?.message).toContain('cannot depend on inputs');
  expect(result.html).not.toContain('<select');
});

it.each([
  [single.replace('name: "B"', 'name: "  "'), select, 'nonempty'],
  [single.replace('ticker: "1"', 'ticker: "001"'), select, 'unique'],
  [single.replace('ticker: "1"', 'ticker: "2"'), select, 'not in the calc domain'],
  [single.replace('ticker: "001"', 'ticker: "00"'), select, 'calc default'],
  [calc(funds + '\ninput fund = [] in array of string[1]'), checkbox, 'string length'],
  [calc(funds + '\ninput fund = 2 in 2..3'), select.replace('row.ticker', 'row.id'), 'range'],
  [calc('funds = for i in range(0, 256) do {id:i, name:"A"}\ninput fund = 0'), select.replace('row.ticker', 'row.id'), '1 to 256'],
  [calc('funds = for i in [1] if i == 0 then {id:i, name:"A"}\ninput fund = 0'), select.replace('row.ticker', 'row.id'), '1 to 256'],
])('rejects invalid generated choices without offering a partial list (%#)', (source, control, message) => {
  const result = renderActive(source + control);
  expect(result.messages[0]?.message).toContain(message);
  expect(result.html).not.toMatch(/<select|<fieldset/);
});

it('accepts 256 options, bounds expansion across repeated templates and never truncates a list', () => {
  const source = calc('funds = for i in range(0, 255) do {id:i, name:"A"}\ninput fund = 0');
  const result = renderActive(source + (select.replace('row.ticker', 'row.id') + '\n').repeat(9));
  expect(result.messages).toEqual([expect.objectContaining({ message: expect.stringContaining('limit 2048') })]);
  expect(result.html.match(/<option /g)).toHaveLength(2048);
});

it('rejects repeated label text over the document budget', () => {
  const source = calc(`funds = for i in range(0, 127) do {id:i, name:"${'a'.repeat(2048)}"}\ninput fund = 0`);
  const result = renderActive(source + (select.replace('row.ticker', 'row.id') + '\n').repeat(2));
  expect(result.messages).toEqual([expect.objectContaining({ message: expect.stringContaining('256 KiB') })]);
});
