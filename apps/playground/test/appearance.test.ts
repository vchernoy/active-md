// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { rememberDocumentStyle, rememberRootChoice } from '../src/appearance';

const key = (name: string) => `active-md.playground.${name}.v1`;
const root = document.documentElement;
beforeEach(() => { localStorage.clear(); delete root.dataset.theme; delete document.body.dataset.activeStyle; });
afterEach(() => { vi.restoreAllMocks(); });
const choose = (select: HTMLSelectElement, value: string) => { select.value = value; select.dispatchEvent(new Event('change')); };

function appearance() {
  const select = document.createElement('select');
  select.id = 'appearance';
  for (const value of ['system', 'light', 'dark']) select.add(new Option(value, value));
  rememberRootChoice(select, 'theme');
  return select;
}

it('applies a choice and keeps it, and the first one means no attribute', () => {
  const select = appearance();
  expect([select.value, root.dataset.theme]).toEqual(['system', undefined]);
  choose(select, 'dark');
  expect([root.dataset.theme, localStorage.getItem(key('appearance'))]).toEqual(['dark', 'dark']);
  delete root.dataset.theme;
  const again = appearance();
  expect([again.value, root.dataset.theme]).toEqual(['dark', 'dark']);
  choose(again, 'system');
  expect([root.dataset.theme, localStorage.getItem(key('appearance'))]).toEqual([undefined, 'system']);
});

it('ignores a stored choice that the control does not have', () => {
  localStorage.setItem(key('appearance'), 'sepia');
  expect([appearance().value, root.dataset.theme]).toEqual(['system', undefined]);
  expect(localStorage.getItem(key('appearance'))).toBe('sepia');
});

function style() {
  const select = document.createElement('select'), doc = document.createElement('article');
  rememberDocumentStyle(select, doc);
  const now = () => [select.value, doc.dataset.activeStyle, document.body.dataset.activeStyle];
  return { select, now };
}

it('offers the styles of the runtime, and applies one to the document and the page around it', () => {
  const { select, now } = style();
  expect([...select.options].map(option => option.text)).toContain('Hand-drawn');
  expect(now()).toEqual(['plain', undefined, undefined]);
  expect(localStorage.length).toBe(0);
  choose(select, 'notebook');
  expect(now()).toEqual(['notebook', 'notebook', 'notebook']);
  expect(style().now()).toEqual(['notebook', 'notebook', 'notebook']);
  choose(select, 'plain');
  expect(now()).toEqual(['plain', undefined, undefined]);
  expect(localStorage.getItem(key('style'))).toBe('plain');
});

it('turns the older Hand-drawn setting into the style, unless a style was chosen', () => {
  localStorage.setItem(key('sketch'), 'on');
  expect(style().now()[0]).toBe('sketch');
  localStorage.setItem(key('style'), 'paper');
  expect(style().now()[0]).toBe('paper');
  localStorage.setItem(key('style'), 'unknown');
  expect(style().now()[0]).toBe('plain');
  localStorage.clear();
  localStorage.setItem(key('sketch'), 'off');
  expect(style().now()[0]).toBe('plain');
});

it('works for the visit when the storage refuses', () => {
  localStorage.setItem(key('appearance'), 'dark');
  localStorage.setItem(key('style'), 'paper');
  const refuse = () => { throw new DOMException('denied', 'SecurityError'); };
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
  const select = appearance();
  expect(select.value).toBe('system');
  choose(select, 'light');
  expect(root.dataset.theme).toBe('light');
  const { select: styles, now } = style();
  expect(now()[0]).toBe('plain');
  choose(styles, 'notebook');
  expect(now()).toEqual(['notebook', 'notebook', 'notebook']);
});
