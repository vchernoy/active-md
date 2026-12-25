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
  await expect(page.locator('#source-position')).toHaveText(`Ln 4, Col 5 · ${document.split('\n').length} lines`);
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


test('caret status follows logical source lines and the active end of a selection, even without diagnostics', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + '?playground=edit');
  const source = page.locator('#source');
  const position = page.locator('#source-position');
  const text = '😀a\n\n\t' + 'long '.repeat(100) + '\nend\n';
  await source.fill(text.replaceAll('\n', '\r\n'));
  await expect(source).toHaveValue(text);
  await expect(position).toHaveText('Ln 5, Col 1 · 5 lines');
  await source.press('Control+Home');
  await expect(position).toHaveText('Ln 1, Col 1 · 5 lines');
  await source.press('ArrowRight');
  await expect(position).toHaveText('Ln 1, Col 3 · 5 lines');
  await source.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(5, 205, 'backward'));
  await expect(position).toHaveText('Ln 3, Col 1 · 5 lines');
  await source.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(5, 205, 'forward'));
  await expect(position).toHaveText('Ln 3, Col 201 · 5 lines');
  await source.fill('');
  await expect(position).toHaveText('Ln 1, Col 1 · 1 line');
  await source.press('Enter');
  await expect(position).toHaveText('Ln 2, Col 1 · 2 lines');
  await page.locator('#mode-view').click();
  await expect(position).toBeHidden();
  await page.locator('#mode-edit').click();
  await expect(position).toHaveText('Ln 2, Col 1 · 2 lines');
  await expect(position).not.toHaveAttribute('aria-live');
});
