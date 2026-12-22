import { expect, test } from '@playwright/test';
import { createPlaygroundServer } from './playground-server';

test('two local Calc modules drive a reactive ActiveMD binding', async ({ page }) => {
  const server = await createPlaygroundServer();
  try {
    await server.listen();
    await page.goto(server.resolvedUrls!.local[0]! + '?playground');
    await page.locator('#mode-edit').click();
    await page.locator('#source').fill([
      '```calc', 'module market { prices = [10, 15]; export {prices} }', '```', '',
      '```calc', 'module portfolio { import market; fn cost(n) n * market.prices[1]; export {cost} }',
      'input shares = 2', '```', '', '::edit[Shares]{input=shares}', '', 'Total = :value[portfolio.cost(shares)]',
    ].join('\n'));
    await page.locator('#mode-view').click();
    await expect(page.getByText('Total = 30', { exact: true })).toBeVisible();
    await page.getByRole('spinbutton', { name: 'Shares' }).fill('4');
    await expect(page.getByText('Total = 60', { exact: true })).toBeVisible();
  } finally {
    await server.close();
  }
});
