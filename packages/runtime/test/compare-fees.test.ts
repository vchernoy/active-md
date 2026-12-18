// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

it('keeps two comparison rates, swaps them together and resets the whole example', () => {
  const md = readFileSync(new NodeURL('../../../examples/compare-fees.md', import.meta.url), 'utf8');
  const { html, messages } = renderActive(md);
  expect(messages).toEqual([]);
  const root = document.createElement('div');
  root.innerHTML = html;
  const live = mount(root);
  const buttons = root.querySelectorAll<HTMLButtonElement>('button.active-apply');
  const difference = () => root.querySelector('output[data-active-value="difference"]')!.textContent;
  expect(difference()).toBe('350.00');
  buttons[4]!.click();
  expect(difference()).toBe('-350.00');
  buttons[1]!.click();
  buttons[3]!.click();
  expect(difference()).toBe('0.00');
  buttons[0]!.click();
  buttons[2]!.click();
  expect(difference()).toBe('350.00');
  live.resetInputs();
  expect(difference()).toBe('350.00');
  live.destroy();
});

it('composes calls over the same old snapshot and never commits an unknown field', () => {
  const md = [
    '```calc', 'input amount = 5', 'input delta = 0', 'input previous = 0',
    'fn update(n) { {amount: n, delta: n - amount} }',
    'fn remember() { {previous: amount} }', '```', '',
    '::edit[Amount]{input=amount apply="update(event.value) with new remember()"}',
  ].join('\n');
  const { html, messages } = renderActive(md);
  expect(messages).toEqual([]);
  const root = document.createElement('div');
  root.innerHTML = html;
  const live = mount(root);
  const input = root.querySelector('input')!;
  const seen: Record<string, number>[] = [];
  live.session.subscribe(() => seen.push(Object.fromEntries(live.session.inputValues())));
  input.value = '8';
  input.dispatchEvent(new Event('input'));
  expect(seen).toEqual([{ amount: 8, delta: 3, previous: 5 }]);
  expect(live.session.apply('{amount: 9, typo: 10}')).toContain('typo');
  expect(live.session.inputValues().get('amount')).toBe(8);
  expect(seen).toHaveLength(1);
  live.destroy();
});

it('repairs a targeted draft even on a no-op preset, leaving other drafts intact', () => {
  const md = ['```calc', 'input a = 5', 'input b = 2', '```', '',
    '::edit[A]{input=a}', '::edit[B]{input=b}', '::button[Restore A]{apply="{a: 5}"}'].join('\n');
  const root = document.createElement('div');
  root.innerHTML = renderActive(md).html;
  const live = mount(root);
  const [a, b] = root.querySelectorAll('input');
  for (const field of [a!, b!]) {
    field.value = '';
    field.dispatchEvent(new Event('input'));
    expect(field.getAttribute('aria-invalid')).toBe('true');
  }
  root.querySelector('button')!.click();
  expect(a!.value).toBe('5');
  expect(a!.hasAttribute('aria-invalid')).toBe(false);
  expect(b!.value).toBe('');
  expect(b!.getAttribute('aria-invalid')).toBe('true');
  live.destroy();
});
