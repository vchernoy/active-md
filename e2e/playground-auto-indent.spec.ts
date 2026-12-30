import { expect, test } from '@playwright/test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';

let server: ViteDevServer;
let url: string;
test.beforeAll(async () => {
  server = await createPlaygroundServer();
  await server.listen();
  url = server.resolvedUrls!.local[0]!;
});
test.afterAll(async () => { await server?.close(); });

test('Enter inherits logical indentation and keeps native undo/redo and autosave (#688)', async ({ page }) => {
  await page.goto(url + '?playground=edit');
  const source = page.locator('#source');
  const before = ['```calc', 'fn f(x) {', '  x + 1', '}', '```', '', ':value[f(2)]'].join('\n');
  await source.fill(before);
  const pos = before.indexOf('x + 1') + 5;
  await source.evaluate((el: HTMLTextAreaElement, at) => el.setSelectionRange(at, at), pos);
  // A native multiline edit can emit multiple input events; save the final text once.
  await source.evaluate(el => {
    el.setAttribute('data-test-saves', '0');
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'active-md.playground.source.v1') {
        el.setAttribute('data-test-saves', String(Number(el.getAttribute('data-test-saves')) + 1));
      }
      return save.call(this, key, value);
    };
  });
  await source.press('Enter');
  const after = before.slice(0, pos) + '\n  ' + before.slice(pos);
  await expect(source).toHaveValue(after);
  await expect(source).toHaveAttribute('data-test-saves', '1');
  expect(await source.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(pos + 3);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('active-md.playground.source.v1'))).toBe(after);
  await source.press('Control+z');
  await expect(source).toHaveValue(before);
  expect(await source.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(pos);
  await source.press('Control+Shift+z');
  await expect(source).toHaveValue(after);
  await page.reload();
  await page.locator('#mode-edit').click();
  await expect(source).toHaveValue(after);
  await expect(page.locator('#problems-title')).toHaveText('No problems');
});

test('selection replacement, mixed whitespace, literal newline and plain Markdown (#688)', async ({ page }) => {
  await page.goto(url + '?playground=edit');
  const source = page.locator('#source');
  const before = '\t  alpha beta\nplain line';
  await source.fill(before);
  await source.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(9, 13));
  await source.press('Enter');
  await expect(source).toHaveValue('\t  alpha \n\t  \nplain line');
  await source.press('Shift+Enter');
  await expect(source).toHaveValue('\t  alpha \n\t  \n\nplain line');
  await source.press('End');
  await source.press('Enter');
  await expect(source).toHaveValue('\t  alpha \n\t  \n\n\nplain line');
});

test('Calc brace indent, Markdown list continuation/exit and opt-out toggle (#688)', async ({ page }) => {
  await page.goto(url + '?playground=edit');
  const source = page.locator('#source');
  const toggle = page.locator('#auto-indent');
  await expect(toggle).toBeChecked();

  const calc = '```calc\nfn f(x) {}\n```';
  await source.fill(calc);
  const bracePos = calc.indexOf('{}') + 1;
  await source.evaluate((el: HTMLTextAreaElement, at) => el.setSelectionRange(at, at), bracePos);
  await source.press('Enter');
  await expect(source).toHaveValue('```calc\nfn f(x) {\n    \n}\n```');
  expect(await source.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(bracePos + 5);

  await source.fill('- first');
  await source.press('End');
  await source.press('Enter');
  await expect(source).toHaveValue('- first\n- ');
  await source.press('Enter');
  await expect(source).toHaveValue('- first\n');

  await toggle.uncheck();
  await source.fill('- stay plain');
  await source.press('End');
  await source.press('Enter');
  await expect(source).toHaveValue('- stay plain\n');
  await page.reload();
  await page.locator('#mode-edit').click();
  await expect(toggle).not.toBeChecked();
});
