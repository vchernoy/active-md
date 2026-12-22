import { expect, test } from '@playwright/test';
import { createPlaygroundServer } from './playground-server';

test('module calls in Calc and ActiveMD compare a reader scenario with fixed defaults', async ({ page }) => {
  const server = await createPlaygroundServer();
  try {
    await server.listen();
    await page.goto(server.resolvedUrls!.local[0]! + '?playground');
    await page.locator('#mode-edit').click();
    await page.locator('#source').fill([
      '```calc', 'module order { input units = 2; input price = 10; cost = units * price; export {cost} }', '```', '',
      '```calc', 'input units = 3', 'basket = order({units: units})', '```', '',
      '```calc', 'module stock { input n = 1; input price = 2; fn cost(k) k * price; value = cost(n); export {value, cost} }',
      'module estimate = stock with {price: units}', '```', '',
      '```calc', 'module portfolio { input lot = {ticker:"VOO", units:1}; input prices=[5,7]; cost=lot.units*prices[0]; export {cost} }',
      'baseLot={lot:{ticker:"SPY", units:units}, prices:[10]}', '```', '',
      'Portfolio = :value[portfolio(baseLot with {prices: [9]}).cost]', '',
      'Quote = :value[estimate.cost(4)]', '',
      '::edit[Units]{input=units}', '',
      'Base = :value[order().cost]', '',
      'Current = :value[basket.cost]', '',
      'Discount = :value[order({units: units, price: 8}).cost]',
    ].join('\n'));
    await page.locator('#mode-view').click();
    const line = (text: string) => page.getByText(text, { exact: true });
    await expect(line('Base = 20')).toBeVisible();
    await expect(line('Portfolio = 27')).toBeVisible();
    await expect(line('Quote = 12')).toBeVisible();
    await expect(line('Current = 30')).toBeVisible();
    await expect(line('Discount = 24')).toBeVisible();
    await page.getByRole('spinbutton', { name: 'Units' }).fill('5');
    await expect(line('Portfolio = 45')).toBeVisible();
    await expect(line('Quote = 20')).toBeVisible();
    await expect(line('Current = 50')).toBeVisible();
    await expect(line('Discount = 40')).toBeVisible();
    await expect(line('Base = 20')).toBeVisible();
  } finally {
    await server.close();
  }
});
