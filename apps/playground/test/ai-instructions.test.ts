// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { setupAIInstructions } from '../src/ai-instructions';

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

it('copies only static guidance even with sharing enabled and falls back to the same selected text', async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const say = vi.fn();
  const button = document.createElement('button');
  const dialog = document.createElement('dialog');
  const field = document.createElement('textarea');
  dialog.append(field);
  dialog.showModal = vi.fn(() => { dialog.open = true; });
  document.body.append(button, dialog);
  setupAIInstructions(button, dialog, say);
  button.click();
  await vi.waitFor(() => expect(say).toHaveBeenCalledWith(expect.stringContaining('copied')));
  const prompt = writeText.mock.calls[0]![0];
  expect(prompt).toContain('https://vchernoy.xyz/active-md/llms.txt');
  expect(dialog.open).toBe(false);

  history.replaceState(null, '', '/active-md/?example=custom#private-fragment');
  document.body.insertAdjacentHTML('beforeend', '<textarea id="source">private draft</textarea><input id="share-values" checked type="checkbox"><input id="share-quiz" checked type="checkbox">');
  button.click();
  await vi.waitFor(() => expect(dialog.open).toBe(true));
  expect(writeText.mock.calls[1]).toEqual([prompt]);
  expect(field.value).toBe(prompt);
  expect(document.activeElement).toBe(field);
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, prompt.length]);
  expect(say).toHaveBeenCalledTimes(1);
});
