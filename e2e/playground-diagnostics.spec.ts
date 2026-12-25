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

test('two diagnostics navigate and reveal their caret, even on narrow wrapped source', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + '?playground=edit');
  const source = page.locator('#source');
  const start = '# Ошибка 😀\n\n```calc\na = absentFirst\n```\n\n';
  const padding = ('A long line wrapping in the editor '.repeat(14) + '\n\n').repeat(80);
  const end = '```calc\nb = absentLast\n```\n';
  const document = start + padding + end;
  await source.fill(document);
  const first = page.locator('#problems button').filter({ hasText: 'absentFirst' });
  const last = page.locator('#problems button').filter({ hasText: 'absentLast' });
  await expect(first).toBeVisible();
  await expect(first).toHaveAccessibleName(/^Error: Line /);
  await expect(last).toBeVisible();
  const position = () => source.evaluate(el => {
    const area = el as HTMLTextAreaElement;
    return { at: area.selectionStart, end: area.selectionEnd, top: area.scrollTop };
  });
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(source).toBeFocused();
  let p = await position();
  expect(p.at).toBe(document.indexOf('absentFirst'));
  expect(p.end).toBe(p.at);
  expect(p.top).toBeLessThan(200);
  await last.click();
  await expect(source).toBeFocused();
  p = await position();
  expect(p.at).toBe(document.indexOf('absentLast'));
  expect(p.end).toBe(p.at);
  expect(p.top).toBeGreaterThan(1000);
  await expect(source).toHaveValue(document);
  await source.fill(document.replace('absentLast', '2'));
  await expect(last).toHaveCount(0);
  await expect(first).toBeVisible();
  await source.fill(document.replace('absentLast', '2').replace('absentFirst', '1'));
  await expect(page.locator('#problems-title')).toHaveText('No problems');
});

test('a captured old diagnostic cannot move the selection while new checks are pending', async ({ page }) => {
  await page.goto(url + '?playground=edit');
  const source = page.locator('#source');
  const document = '```calc\nx = absent\n```';
  await source.fill(document);
  const problem = page.locator('#problems button').filter({ hasText: 'absent' });
  await expect(problem).toBeVisible();
  const result = await problem.evaluate((old, updated) => {
    const area = window.document.querySelector<HTMLTextAreaElement>('#source')!;
    area.value = updated;
    area.setSelectionRange(1, 1);
    area.dispatchEvent(new Event('input', { bubbles: true }));
    (old as HTMLButtonElement).click();
    return { selectionStart: area.selectionStart, count: window.document.querySelectorAll('#problems button').length };
  }, 'Heading\n\n' + document);
  expect(result).toEqual({ selectionStart: 1, count: 0 });
  await expect(problem).toContainText('Line 4');
  await problem.click();
  expect(await source.evaluate(el => (el as HTMLTextAreaElement).selectionStart)).toBe(('Heading\n\n' + document).indexOf('absent'));
});
