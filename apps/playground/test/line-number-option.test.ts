// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { rememberLineNumberOption } from '../src/line-number-option';

const KEY = 'active-md.playground.line-numbers.v1';
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); document.body.replaceChildren(); });

function checkbox(checked = false) {
  const option = document.createElement('input');
  option.type = 'checkbox';
  option.checked = checked;
  document.body.append(option); // a checkbox outside the page has no change event
  const changed = vi.fn();
  rememberLineNumberOption(option, changed);
  return { option, changed };
}

it('starts as it was left, and off at first', () => {
  expect(checkbox(true).option.checked).toBe(false);
  localStorage.setItem(KEY, 'on');
  const { option, changed } = checkbox();
  expect(option.checked).toBe(true);
  expect(changed).not.toHaveBeenCalled();
  localStorage.setItem(KEY, 'true');
  expect(checkbox(true).option.checked).toBe(false);
});

it('stores a change before it is announced', () => {
  const { option, changed } = checkbox();
  const stored: (string | null)[] = [];
  changed.mockImplementation(() => stored.push(localStorage.getItem(KEY)));
  option.click();
  option.click();
  expect(stored).toEqual(['on', 'off']);
});

it('works without the storage', () => {
  localStorage.setItem(KEY, 'on');
  vi.stubGlobal('localStorage', undefined);
  const { option, changed } = checkbox(true);
  expect(option.checked).toBe(false);
  option.click();
  expect(option.checked).toBe(true);
  expect(changed).toHaveBeenCalledOnce();
});

it('works when the storage refuses to read and to write', () => {
  localStorage.setItem(KEY, 'on');
  const refuse = () => { throw new DOMException('denied', 'SecurityError'); };
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
  const { option, changed } = checkbox(true);
  expect(option.checked).toBe(false);
  option.click();
  expect(option.checked).toBe(true);
  expect(changed).toHaveBeenCalledOnce();
});
