// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createHighlightOption } from '../src/highlight-option';

function checkbox(checked = false) {
  const option = document.createElement('input');
  option.type = 'checkbox';
  option.checked = checked;
  return option;
}

it('starts off, whatever the browser restored', () => {
  const box = checkbox(true);
  const option = createHighlightOption(box, true);
  expect([box.checked, box.disabled, option.wanted()]).toEqual([false, false, false]);
  box.checked = true;
  expect(option.wanted()).toBe(true);
});

it('can not be wanted for a shared document', () => {
  const box = checkbox(true);
  const option = createHighlightOption(box, false);
  expect([box.checked, box.disabled]).toEqual([false, true]);
  box.checked = true;
  expect(option.wanted()).toBe(false);
});

it('goes off with a shared document, and keeps the choice for the next own text', () => {
  const box = checkbox();
  const option = createHighlightOption(box, true);
  box.checked = true;
  option.allow(true);
  expect(option.wanted()).toBe(true);
  option.allow(false);
  expect([box.checked, box.disabled]).toEqual([false, true]);
  option.allow(true);
  expect([box.checked, box.disabled]).toEqual([false, false]);
});
