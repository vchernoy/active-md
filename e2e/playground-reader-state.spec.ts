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

test('mode switches preserve accepted values; reset and recipients use authored defaults unless values are included', async ({ page, context }) => {
  await page.goto(url);
  await expect(page.locator('#source')).not.toHaveValue('');
  const source = await page.locator('#source').inputValue();
  await page.locator('#mode-view').click();
  const years = page.locator('[data-active-input="years"]');
  await years.fill('20');
  await years.fill('0'); // Only the last accepted value survives a remount.
  await page.locator('#mode-edit').click();
  await expect(page.locator('#source')).toHaveValue(source);
  await page.locator('#mode-view').click();
  await expect(years).toHaveValue('20');
  await expect(page.locator('output[data-active-value="final"]')).toContainText('46');
  await page.locator('#share').click();
  await expect(page).toHaveURL(/#doc=/);
  await expect(page.locator('#status')).toContainText('authored defaults');
  const recipient = await context.newPage();
  await recipient.goto(page.url());
  await expect(recipient.locator('[data-active-input="years"]')).toHaveValue('10');
  await recipient.close();
  // Include my values (#293) is off by default; ticked, the recipient sees the sender's numbers.
  await expect(page.locator('#share-values')).not.toBeChecked();
  await page.locator('#share-values').check();
  await page.locator('#share').click();
  await expect(page.locator('#status')).toContainText('includes your current values');
  const withValues = await context.newPage();
  await withValues.goto(page.url());
  await expect(withValues.locator('[data-active-input="years"]')).toHaveValue('20');
  await expect(withValues.locator('output[data-active-value="final"]')).toContainText('46');
  await expect(withValues.locator('#status')).toContainText('sender\'s values');
  await expect(withValues.locator('#share-values')).not.toBeChecked();
  await withValues.locator('#reset-values').click();
  await expect(withValues.locator('[data-active-input="years"]')).toHaveValue('10');
  await withValues.close();
  await page.locator('#share-values').uncheck();
  await page.locator('#reset-values').click();
  await expect(years).toHaveValue('10');
  await years.fill('20');
  await page.locator('#mode-edit').click();
  await page.locator('#source').fill(source + '\n\nChanged source');
  await page.locator('#mode-view').click();
  await expect(years).toHaveValue('10');
  await years.fill('20');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#examples').selectOption('compound-interest');
  await expect(years).toHaveValue('10');
});
