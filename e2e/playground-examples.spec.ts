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

test('the Examples picker opens named examples without touching the draft', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('active-md.playground.source.v1') === null) localStorage.setItem('active-md.playground.source.v1', 'My existing draft');
  });
  await page.goto(url + '?playground');
  await expect(page.locator('#source')).toHaveValue('My existing draft');
  // Leaving the regular Playground keeps the saved draft, so it does not ask.
  let asked = 0;
  page.on('dialog', dialog => { asked++; void dialog.dismiss(); });
  await page.locator('#examples').selectOption('queue-recovery');
  await expect(page).toHaveURL(/\?example=queue-recovery$/);
  await expect(page.locator('[data-active-value="backlog"]').first()).toBeVisible();
  await expect(page.locator('#examples')).toHaveValue('');
  // Edited examples ask before their tab-local edits are lost; dismissing stays.
  await page.locator('#mode-edit').click();
  await page.locator('#source').fill('Edited queue example');
  await page.locator('#examples').selectOption('api-throughput');
  expect(asked).toBe(1);
  await expect(page).toHaveURL(/\?example=queue-recovery$/);
  await expect(page.locator('#source')).toHaveValue('Edited queue example');
  page.removeAllListeners('dialog');
  page.once('dialog', dialog => void dialog.accept());
  await page.locator('#examples').selectOption('api-throughput');
  await expect(page).toHaveURL(/\?example=api-throughput$/);
  await expect(page.locator('[data-active-value="minutes"]')).toHaveText('33.3');
  await page.locator('#examples').selectOption('compound-interest');
  await expect(page).toHaveURL(/\?example=compound-interest$/);
  await expect(page.locator('[data-active-input="years"]')).toHaveValue('10');
  await page.goto(url + '?playground');
  await expect(page.locator('#source')).toHaveValue('My existing draft');
});

test('reader values survive reload per example; Reset values and shared links use authored defaults', async ({ page, context }) => {
  await page.goto(url + '?example=api-rate-limit');
  const minutes = page.locator('[data-active-value="minutes"]');
  const slider = page.getByRole('slider', { name: 'Concurrent requests' });
  await slider.focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect(minutes).toHaveText('8.3');
  await page.reload();
  await expect(slider).toHaveValue('4');
  await expect(minutes).toHaveText('8.3');
  // Another example and the draft keep their own values.
  await page.goto(url + '?example=queue-recovery');
  await expect(page.getByRole('slider', { name: 'Processing capacity' })).toHaveValue('150');
  await page.goto(url + '?playground');
  await expect(page.locator('[data-active-input="years"]')).toHaveValue('10');
  // A share link from the same browser still opens with authored defaults.
  await page.goto(url + '?example=api-rate-limit');
  await expect(slider).toHaveValue('4');
  await page.locator('#share').click();
  await expect(page).toHaveURL(/#doc=/);
  const recipient = await context.newPage();
  await recipient.goto(page.url());
  await expect(recipient.getByRole('slider', { name: 'Concurrent requests' })).toHaveValue('1');
  await recipient.close();
  await page.locator('#reset-values').click();
  await expect(slider).toHaveValue('1');
  await page.reload();
  await expect(slider).toHaveValue('1');
  await expect(minutes).toHaveText('33.3');
});
