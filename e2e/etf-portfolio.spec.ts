import { expect, test } from '@playwright/test';
import { createPlaygroundServer } from './playground-server';

test('ETF picker loads saved shares and edits one position through sorting, removal and an empty portfolio', async ({ page }) => {
  const server = await createPlaygroundServer();
  try {
    await server.listen();
    await page.goto(server.resolvedUrls!.local[0]! + '?example=etf-portfolio');
    const doc = page.locator('#doc');
    const fund = doc.getByRole('combobox', { name: 'Fund' });
    const shares = doc.getByRole('spinbutton', { name: 'Shares' });
    const add = doc.getByRole('button', { name: 'Add position' });
    const remove = doc.getByRole('button', { name: 'Remove position' });
    const table = doc.getByRole('table', { name: 'Largest positions first' });
    const tickers = table.getByRole('rowheader');
    const total = doc.locator('output[data-active-value="total"]');

    await expect(fund.locator('option')).toHaveText([
      'VOO — S&P 500', 'VXUS — International stocks', 'BND — U.S. bonds', 'SGOV — Treasury bills',
    ]);
    await expect(tickers).toHaveText(['VOO', 'VXUS']);
    await expect(total).toHaveText('2,600.00');
    await fund.selectOption('BND');
    await expect(shares).toHaveValue('1');
    await shares.fill('12');
    await add.click();
    await expect(tickers).toHaveText(['VOO', 'BND', 'VXUS']);
    await expect(total).toHaveText('3,500.00');

    await shares.fill('32');
    await expect(total).toHaveText('3,500.00');
    await doc.getByRole('button', { name: 'Save shares' }).click();
    await expect(tickers).toHaveText(['BND', 'VOO', 'VXUS']);
    await expect(table.locator('tbody tr').first().getByRole('cell')).toHaveText(['32', '75', '2,400.00', '48%']);
    await expect(total).toHaveText('5,000.00');

    await shares.fill('99');
    await fund.selectOption('VXUS');
    await expect(shares).toHaveValue('10');
    await remove.click();
    await fund.selectOption('BND');
    await expect(shares).toHaveValue('32');
    await remove.click();
    await expect(tickers).toHaveText(['VOO']);
    await fund.selectOption('VOO');
    await remove.click();
    await expect(table).toBeHidden();
    await expect(doc.getByText(/Your portfolio is empty/)).toBeVisible();
    await expect(total).toHaveText('0.00');

    await fund.selectOption('SGOV');
    await add.click();
    await expect(tickers).toHaveText(['SGOV']);
    await expect(total).toHaveText('100.00');
  } finally {
    await server.close();
  }
});
