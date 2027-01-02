// @vitest-environment jsdom
import type { RenderMessage } from '@vchernoy/remark-active';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createProblemList } from '../src/problem-list';

// jsdom has no layout for the caret, and doesn't scroll.
beforeEach(() => {
  vi.stubGlobal('scrollBy', () => {});
  Object.assign(Range.prototype, { getBoundingClientRect: () => ({ top: 0, left: 0 }) });
});
afterEach(() => { vi.unstubAllGlobals(); delete (Range.prototype as Partial<Range>).getBoundingClientRect; document.body.replaceChildren(); });

const text = 'one\ntwo';
function start() {
  document.body.innerHTML = '<textarea></textarea><h2></h2><ul></ul>';
  const source = document.querySelector('textarea')!, title = document.querySelector('h2')!, list = document.querySelector('ul')!;
  source.value = text;
  const gutter = { clear: vi.fn(), messages: vi.fn() };
  const jumped = vi.fn();
  return { source, title, list, gutter, jumped, problems: createProblemList({ source, title, list, gutter, jumped }) };
}
const message = (rest: Partial<RenderMessage>): RenderMessage => ({ severity: 'error', message: 'x < 1', ...rest });

it('lists problems with their place, and marks their lines', () => {
  const { title, list, gutter, problems } = start();
  const messages = [message({ line: 2, column: 2 }), message({ line: 1, severity: 'warning' })];
  problems.show(text, messages);
  expect(gutter.messages.mock.calls).toEqual([[text, messages]]);
  expect(title.textContent).toBe('2 problems');
  expect(list.innerHTML).toBe('<li><button class="error" type="button" aria-label="Error: Line 2:2 — x &lt; 1">Line 2:2 — x &lt; 1</button></li>'
    + '<li><button class="warning" type="button" aria-label="Warning: Line 1 — x &lt; 1">Line 1 — x &lt; 1</button></li>');
});

it('has no button for a problem without a place in the text', () => {
  const { list, problems } = start();
  problems.show(text, [message({}), message({ line: 3, severity: 'warning' })]);
  expect(list.innerHTML).toBe('<li><span class="visually-hidden">Error: </span><span class="error">x &lt; 1</span></li>'
    + '<li><span class="visually-hidden">Warning: </span><span class="warning">Line 3 — x &lt; 1</span></li>');
});

it('counts the problems', () => {
  const { title, problems } = start();
  for (const [count, words] of [[0, 'No problems'], [1, '1 problem'], [3, '3 problems']] as const) {
    problems.show(text, Array.from({ length: count }, () => message({ line: 1 })));
    expect(title.textContent).toBe(words);
  }
});

it('jumps to a problem, but not into another text', () => {
  const { source, list, jumped, problems } = start();
  problems.show(text, [message({ line: 2, column: 2 })]);
  const button = list.querySelector('button')!;
  button.click();
  expect(document.activeElement).toBe(source);
  expect([source.selectionStart, source.selectionEnd]).toEqual([5, 5]);
  expect(jumped).toHaveBeenCalledOnce();
  source.value = 'zero\n' + text;
  source.setSelectionRange(0, 0);
  button.click();
  expect(source.selectionStart).toBe(0);
  expect(jumped).toHaveBeenCalledOnce();
});

it('forgets what it knew while the text is checked, and when that fails', () => {
  const { title, list, gutter, problems } = start();
  problems.show(text, [message({ line: 1 })]);
  problems.checking();
  expect([title.textContent, list.childElementCount]).toEqual(['Checking…', 0]);
  expect(gutter.clear).toHaveBeenCalledOnce();
  problems.failed('Too slow.');
  expect([title.textContent, list.childElementCount]).toEqual(['Too slow.', 0]);
});
