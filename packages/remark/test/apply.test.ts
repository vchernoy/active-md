import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderActive } from '../src/index.js';

const calc = '```calc\ninput x = 1 in 0..1\ninput y = 2\ninput extras = [1]\nk = 5\nfn scenario(n) { y: 10 * n + 7 }\n```\n\n';

it('renders safe inert buttons for presets, functions and swaps without requiring a target control', () => {
  const result = renderActive(calc + [
    '::button[Scenario {{k}} <img src=x onerror=bad>]{apply="scenario(k)"}',
    '::button[**Preset**]{apply="{ x: 0, extras: [2] }"}',
    '::button[Swap]{apply="{ x: y, y: x }"}',
    ':value[y]',
  ].join('\n\n'));
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  const buttons = [...doc.querySelectorAll('button')];
  expect(buttons.map(b => b.dataset.activeApply)).toEqual(['scenario(k)', '{ x: 0, extras: [2] }', '{ x: y, y: x }']);
  expect(buttons.every(b => b.type === 'button' && b.disabled)).toBe(true);
  expect(buttons[0]?.textContent).toBe('Scenario 5 <img src=x onerror=bad>');
  expect(buttons[1]?.textContent).toBe('Preset');
  expect(doc.querySelector('img, [onerror], [onclick]')).toBeNull();
  expect(doc.querySelector('output')?.textContent).toBe('2');
});

it('attaches apply and its guard only to the edited input owner, including independent and array checkboxes', () => {
  const choices = '[X]{input=x apply="scenario(event.value)"}\n::option[Zero]{value=0}\n::option[One]{value=1}\n:::';
  const result = renderActive(calc + [
    ':edit[X]{input=x step=1 disabled="y < 0" apply="scenario(event.value)"}',
    '::slider[X]{input=x step=1 apply="scenario(event.value)"}',
    ':checkbox[X]{input=x apply="scenario(event.value)"}',
    ':::checkboxes[Settings]\n::checkbox[X]{input=x apply="scenario(event.value)"}\n:::',
    ':::radio' + choices, ':::select' + choices,
    ':::checkbox[Extras]{input=extras apply="{y: sum(event.value)}"}\n::option[A]{value=1}\n:::',
  ].map(widget => widget.replace(' apply=', ' require="y > 0" message="Check y" apply=')).join('\n\n'));
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  const owners = [...doc.querySelectorAll<HTMLElement>('[data-active-apply]')];
  expect([...doc.querySelectorAll('[data-active-require], [data-active-message]')]).toEqual(owners);
  expect(owners.every(el => el.dataset.activeRequire === 'y > 0' && el.dataset.activeMessage === 'Check y')).toBe(true);
  expect(owners.map(el => el.tagName)).toEqual(['INPUT', 'INPUT', 'INPUT', 'INPUT', 'FIELDSET', 'SELECT', 'FIELDSET']);
  expect(owners.map(el => el.dataset.activeInput)).toEqual(['x', 'x', 'x', 'x', 'x', 'x', 'extras']);
  expect(owners.map(el => el.dataset.activeApply)).toEqual([...Array(6).fill('scenario(event.value)'), '{y: sum(event.value)}']);
});

it('allows explicit source replacement while keeping references to the old input intact', () => {
  const expression = '{x: 1 - event.value, y: x}';
  const result = renderActive(calc + `:edit[X]{input=x apply="${expression}"}`);
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  expect(doc.querySelector('input')?.getAttribute('data-active-apply')).toBe(expression);
  expect(doc.querySelector('input')?.value).toBe('1');
});

it.each([
  ['::button[Run]', 'needs apply'],
  ['::button[Run]{apply="  "}', 'needs apply'],
  ['::button[]{apply="scenario(5)"}', 'nonempty'],
  ['::button[Run]{apply="scenario(5)" onclick=bad}', 'only apply'],
  ['::button[Run]{apply="x + 1"}', 'apply:'],
  ['::button[Run]{apply="{ missing: 1 }"}', 'missing'],
  ['::button[Run]{apply="{ extras: 1 }"}', 'extras'],
  ['::button[Run]{apply="{y: event.value}"}', 'apply:'],
  [':edit[X]{input=x apply="{extras: event.value}"}', 'extras'],
  [':input[x]{apply="scenario(event.value)"}', ':edit or :slider'],
])('rejects malformed or invalid actions at their source (%s)', (source, message) => {
  const result = renderActive(calc + source);
  expect(result.messages).toContainEqual(expect.objectContaining({ severity: 'error', line: 9, column: 1, message: expect.stringContaining(message) }));
  expect(result.html).not.toMatch(/data-active-apply|<button|onclick=/);
});

it('rejects per-option actions at the option and protects quiz seeds even when declared later', () => {
  const result = renderActive(calc + ':::select[X]{input=x}\n::option[One]{value=1 apply="scenario(event.value)"}\n:::\n\n' +
    '::button[Change seed]{apply="{y: 5}"}\n\n:::question{type=number}\n:answer[2]\n:::\n\n::quiz-submit[Check]{seed=y}');
  expect(result.messages).toContainEqual(expect.objectContaining({ line: 10, message: expect.stringContaining('::option') }));
  expect(result.messages).toContainEqual(expect.objectContaining({ line: 13, message: expect.stringContaining('protected') }));
  expect(result.html).not.toContain('data-active-apply');
});

it('bounds combined button and edit actions per document', () => {
  const result = renderActive(calc + '::button[Run]{apply="scenario(5)"}\n\n'.repeat(256) + ':edit{input=x apply="scenario(event.value)"}');
  expect(result.messages).toEqual([expect.objectContaining({ severity: 'error', message: expect.stringContaining('limit 256') })]);
  expect(result.html.match(/data-active-apply=/g)).toHaveLength(256);
});

it('keeps apply on the multiple select itself', () => {
  const result = renderActive(calc + ':::select[Extras]{input=extras size=3 multiple apply="{y: sum(event.value)}"}\n::option[A]{value=1}\n:::');
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  expect(doc.querySelector('select[multiple][size="3"]')?.getAttribute('data-active-apply')).toBe('{y: sum(event.value)}');
});

it.each([
  [':edit[X]{input=x require="x" message="Wait"}', 'needs apply'],
  ['::button[Run]{apply="scenario(5)" require="x"}', 'message'],
  ['::button[Run]{apply="scenario(5)" message="Wait"}', 'require'],
  ['::button[Run]{apply="scenario(5)" require="event.value" message="Wait"}', 'only for an input edit'],
  [':checkbox[X]{input=x apply="scenario(x)" require="{x:1}" message="Wait"}', 'require'],
  ['::slider[X]{input=x apply="scenario(x)" require="unknown" message="Wait"}', 'unknown'],
])('diagnoses an invalid guard at the action before rendering (%s)', (source, message) => {
  const result = renderActive(calc + source);
  expect(result.messages).toContainEqual(expect.objectContaining({ severity: 'error', line: 9, column: 1, message: expect.stringContaining(message) }));
  expect(result.html).not.toMatch(/data-active-(apply|require|message)/);
});
