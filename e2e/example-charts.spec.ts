import { expect, test } from '@playwright/test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';
let server: ViteDevServer;
test.beforeAll(async () => { server = await createPlaygroundServer(); await server.listen(); });
test.afterAll(async () => { await server?.close(); });
const open = async (page: import('@playwright/test').Page, id: string) => {
  await page.goto(server.resolvedUrls!.local[0]! + '?example=' + id);
  await expect(page.locator('#doc h1')).toBeVisible();
  return page.locator('#doc');
};

test('loan payment: the pie, first payment and term bars follow the loan', async ({ page }) => {
  const doc = await open(page, 'loan-payment');
  const pie = doc.locator('.active-pie');
  await expect(pie).toContainText('250,000 (54%)');
  await expect(pie).toContainText('210,566 (46%)');
  await expect(doc.locator('output[data-active-value="firstInterest"]')).toHaveText('1,145.83');
  const bars = doc.getByRole('list', { name: /Total interest at the same rate/ }).getByRole('listitem');
  await expect(bars).toHaveCount(5);
  await expect(bars.filter({ hasText: '15 years' })).toContainText('117,688');
  await doc.getByRole('slider', { name: 'Term in years' }).fill('15');
  await expect(bars.filter({ hasText: 'Your term' })).toContainText('117,688');
});

test('split the bill: a tip radio, a custom tip only when chosen, and the rounding note', async ({ page }) => {
  const doc = await open(page, 'split-the-bill');
  const each = doc.locator('output[data-active-value="each"]');
  await expect(each).toHaveText('46.00');
  await expect(doc.getByRole('slider', { name: 'Tip percent' })).toBeHidden();
  await expect(doc.getByText('Rounding up')).toBeHidden();
  await doc.getByRole('radio', { name: '20%' }).check();
  await expect(each).toHaveText('48.00');
  await doc.getByRole('radio', { name: 'Another amount' }).check();
  const custom = doc.getByRole('slider', { name: 'Tip percent' });
  await expect(custom).toBeVisible();
  await custom.fill('25');
  await expect(each).toHaveText('50.00');
  const bill = doc.getByRole('spinbutton', { name: 'Bill' });
  await bill.fill('100'); await bill.press('Enter');
  await expect(each).toHaveText('41.67');
  await expect(doc.getByText('Rounding up')).toBeVisible();
});

test('phone plans: bill bars and a break-even number line', async ({ page }) => {
  const doc = await open(page, 'compare-plans');
  const bars = doc.getByRole('list', { name: /Your bill this month/ }).getByRole('listitem');
  await expect(bars.filter({ hasText: 'Basic' })).toContainText('19.00');
  await expect(bars.filter({ hasText: 'Unlimited' })).toContainText('25.00');
  const line = doc.locator('.active-numberline');
  await expect(line).toContainText('0 to 10');
  await expect(line).toContainText(/You\s*8/);
  const fee = doc.getByRole('spinbutton', { name: 'Unlimited monthly fee' });
  await fee.fill('20'); await fee.press('Enter');
  await expect(line).toContainText('0 to 8.3');
  await fee.fill('5'); await fee.press('Enter');
  await expect(line).toBeHidden();
});

test('API throughput: a rate-limit meter and the concurrency that reaches it', async ({ page }) => {
  const doc = await open(page, 'api-throughput');
  const meter = doc.getByRole('meter', { name: 'Rate limit in use' });
  await expect(meter).toHaveAttribute('value', '0.25');
  await expect(doc.locator('output[data-active-value="enough"]')).toHaveText('4');
  const concurrency = doc.getByRole('slider', { name: 'Concurrent requests' });
  const have = doc.locator('output[data-active-value="concurrency"][data-active-good]');
  await concurrency.fill('4');
  await expect(meter).toHaveAttribute('value', '1');
  await expect(have).toHaveClass(/active-tone-good/);
  await concurrency.fill('8');
  await expect(meter).toHaveAttribute('value', '1');
  await expect(have).toHaveClass(/active-tone-bad/);
});
