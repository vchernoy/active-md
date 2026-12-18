// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

it('charges separately for equal-priced extras and applies the discount to each rental day', () => {
  const source = readFileSync(new NodeURL('../../../examples/numeric-checkboxes.md', import.meta.url), 'utf8');
  const { html, messages } = renderActive(source);
  expect(messages).toEqual([]);
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.replaceChildren(root);
  const live = mount(root);
  const [member, basket, lock] = root.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
  const total = () => root.querySelector('output[data-active-value="total"]')!.textContent;
  expect(total()).toBe('44');
  lock!.click();
  expect(basket!.checked).toBe(true);
  expect(total()).toBe('48');
  member!.click();
  expect(total()).toBe('38');
  basket!.click();
  expect(lock!.checked).toBe(true);
  expect(total()).toBe('34');
  live.resetInputs();
  expect(total()).toBe('44');
  live.destroy();
  root.remove();
});
