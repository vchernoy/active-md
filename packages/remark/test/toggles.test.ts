import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderActive } from '../src/index.js';

const calc = '```calc\ninput x = 1\ninput y = 0 in -1..1\nk = 3\n```\n\n';
const toggle = ':checkbox[Учесть инфляцию 3%]{input=x}';

it('renders native checked and unchecked controls with static labels and a separate group legend', () => {
  const result = renderActive(calc + toggle + '\n\n:checkbox[Fee {{k}}%]{input=y}\n\n' +
    ':::checkboxes[Settings {{k}}]\n::checkbox[**Tax** & <img src=x>]{input=x}\n::checkbox[Fees]{input=y}\n:::');
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  expect(doc.querySelector('legend')?.textContent).toBe('Settings 3');
  expect(doc.querySelector('fieldset')?.hasAttribute('data-active-input')).toBe(false);
  expect(doc.querySelector('img')).toBeNull();
  expect([...doc.querySelectorAll('label')].map(el => el.textContent)).toEqual(['Учесть инфляцию 3%', 'Fee 3%', 'Tax & <img src=x>', 'Fees']);
  expect([...doc.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].map(el => [el.dataset.activeInput, el.checked]))
    .toEqual([['x', true], ['y', false], ['x', true], ['y', false]]);
});

it.each([
  [':checkbox[]{input=x}', 'nonempty'], [':checkbox[Fee]{input=x disabled}', 'only input'],
  [':::checkboxes\n::checkbox[Fee]{input=x}\n:::', 'nonempty'],
  [':::checkboxes[Fees]\n::option[A]{value=0}\n:::', 'children'],
  [':::when[x]\n' + toggle + '\n:::', 'hide its own'],
  ['::::when[x]\n:::checkboxes[Fees]\n::checkbox[Fee]{input=x}\n:::\n::::', 'hide its own'],
])('diagnoses %s', (source, message) => {
  expect(renderActive(calc + source).messages).toContainEqual(expect.objectContaining({ message: expect.stringContaining(message), severity: 'error', line: 7 }));
});

it.each(['0.5', '0 in -1..0', '1 in 1..2'])('rejects invalid checkbox default or range %s', value => {
  expect(renderActive(calc.replace('input x = 1', 'input x = ' + value) + toggle).messages[0]?.message).toMatch(/checkbox (default|input range)/);
});

it.each([':edit[X]{input=x}', ':slider[X]{input=x min=0 max=1 step=0.5}',
  ':::radio[X]{input=x}\n::option[One]{value=1}\n::option[Two]{value=2}\n:::',
  ':::select[X]{input=x}\n::option[One]{value=1}\n:::',
])('flags a conflicting peer in either order %s', peer => {
  for (const source of [toggle + '\n\n' + peer, peer + '\n\n' + toggle])
    expect(renderActive(calc + source).messages[0]?.message).toMatch(/sharing a checkbox input/);
});

it('warns on a misplaced leaf and preserves it literally', () => {
  const result = renderActive(calc + ':' + toggle);
  expect(result.messages[0]).toMatchObject({ severity: 'warning', line: 7 });
  expect(result.html).toContain(':' + toggle);
});

it('reports array bindings on the specific group child', () => {
  const result = renderActive(calc.replace('input x = 1', 'input x = []') + ':::checkboxes[Options]\n::checkbox[Bad]{input=x}\n:::');
  expect(result.messages).toEqual([expect.objectContaining({ line: 8, severity: 'error', message: expect.stringContaining('numeric') })]);
});

it('shares a binary radio and select domain regardless of order', () => {
  const options = '[Enabled]{input=x}\n::option[No]{value=0}\n::option[Yes]{value=1}\n:::';
  expect(renderActive(calc + ':::radio' + options + '\n\n' + toggle + '\n\n:::select' + options).messages).toEqual([]);
});
