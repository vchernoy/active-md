import { expect, test } from '@playwright/test';
import { loan, loanText } from '../apps/playground/test/loan-fixture';
import { createPlaygroundServer } from './playground-server';

let server: Awaited<ReturnType<typeof createPlaygroundServer>>;
let url: string;
test.use({ locale: 'en-US' });
test.beforeAll(async () => { server = await createPlaygroundServer(); await server.listen(); url = server.resolvedUrls!.local[0]!; });
test.afterAll(async () => { await server.close(); });

test('Share with your AI copies the loan example as the reader set it, also on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async (text: string) => { (window as unknown as { copied: string }).copied = text; } },
  }));
  await page.goto(url + '?playground=edit');
  await page.locator('#source').fill(loan);
  const button = page.getByRole('button', { name: 'Share with your AI' });
  await expect(button).toBeHidden();
  await page.locator('#mode-view').click();
  await page.getByRole('slider', { name: 'Years' }).fill('20');
  // Reachable without scrolling the row of controls, which stays inside the page.
  await expect(button).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button.click();
  await expect(page.locator('#status')).toHaveText('Copied. Paste it into your AI chat.');
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(loanText);
});

test('without a clipboard the same text is selected in a dialog', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await page.goto(url + '?example=queue-recovery');
  const button = page.getByRole('button', { name: 'Share with your AI' });
  await expect(button).toBeEnabled();
  await button.press('Enter');
  const text = page.getByRole('dialog', { name: 'Share with your AI' }).getByRole('textbox');
  await expect(text).toBeFocused();
  // The slider starts at 150, so nothing reads as changed.
  await expect(text).toHaveValue(/^Will our queue recover after an outage\?\n\nInputs\n[^]*capacity = 150 {3}\(Processing capacity\)\n/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await text.press('Escape');
  await expect(button).toBeFocused();
});
