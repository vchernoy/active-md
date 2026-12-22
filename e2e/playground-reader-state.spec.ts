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
  await page.goto(url + '?playground');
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

test('values-sharing consent survives a view switch but resets for new source (#352)', async ({ page, context }) => {
  await page.goto(url + '?playground');
  await expect(page.locator('#source')).not.toHaveValue('');
  const source = await page.locator('#source').inputValue();
  await page.locator('#mode-view').click();
  const years = page.locator('[data-active-input="years"]');
  await years.fill('20');
  await page.locator('#share-values').check();
  await page.locator('#mode-edit').click();
  await page.locator('#mode-view').click();
  await expect(page.locator('#share-values')).toBeChecked();
  await expect(years).toHaveValue('20');

  // New source: the box clears, and a link made from it carries no values until it is ticked again.
  await page.locator('#mode-edit').click();
  await page.locator('#source').fill(source + '\n\nAnother document');
  await expect(page.locator('#share-values')).not.toBeChecked();
  await page.locator('#mode-view').click();
  await years.fill('30');
  await page.locator('#share').click();
  await expect(page).toHaveURL(/#doc=/);
  await expect(page).not.toHaveURL(/&in=/);
  const recipient = await context.newPage();
  await recipient.goto(page.url());
  await expect(recipient.locator('[data-active-input="years"]')).toHaveValue('10');
  await recipient.close();

  await page.locator('#share-values').check();
  await page.locator('#share').click();
  await expect(page).toHaveURL(/&in=/);
  await expect(page).not.toHaveURL(/&s=/); // Numeric-only links keep the legacy format.
  const optedIn = await context.newPage();
  await optedIn.goto(page.url());
  await expect(optedIn.locator('[data-active-input="years"]')).toHaveValue('30');
  await optedIn.close();
});

test('replacing source with the in-place example clears values-sharing consent (#352)', async ({ page }) => {
  await page.goto(url + '?playground');
  await expect(page.locator('#source')).not.toHaveValue('');
  await page.locator('#mode-edit').click();
  await page.locator('#source').fill((await page.locator('#source').inputValue()) + '\n\nEdited');
  await page.locator('#share-values').check();
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#examples').selectOption('compound-interest');
  await expect(page.locator('#status')).toHaveText('Example loaded.');
  await expect(page.locator('#share-values')).not.toBeChecked();
});

test('nested portfolio rows survive reload and share, scroll locally on mobile and reset together (#559)', async ({ page, browser }) => {
  const source = [
    '```calc',
    'input shares = 1',
    'input lots = [] in array[..3] of {fund: 1..2, trades: array[2] of number}',
    'amount = sum(for lot in lots do sum(lot.trades))',
    '```', '',
    '::button[Buy]{apply="{shares: 7, lots: [{fund:2,trades:[5,3]}, {fund:1,trades:[3,4]}, {fund:2,trades:[5,3]}]}"}', '',
    ':value[shares] :value[amount]', '',
    ':::table[Portfolio]{rows=lots limit=3}',
    '::col[Fund]{value=row.fund}',
    '::col[First]{value="row.trades[0]"}',
    '::col[Second]{value="row.trades[1]"}',
    // Force local horizontal scrolling even when headings wrap.
    ...Array.from({ length: 6 }, (_, i) => `::col[Year ${i + 1}]{value="sum(row.trades) * ${i + 1}"}`),
    '::col[Total]{value="sum(row.trades)"}',
    ':::',
  ].join('\n');
  await page.goto(url + '?playground');
  await expect(page.locator('#source')).not.toHaveValue('');
  await page.locator('#mode-edit').click();
  await page.locator('#source').fill(source);
  await page.locator('#mode-view').click();
  await page.getByRole('button', { name: 'Buy' }).click();
  const cells = ['2', '5', '3', '8', '1', '3', '4', '7', '2', '5', '3', '8'];
  const dataCells = 'tbody tr > :is(:nth-child(-n+3), :last-child)';
  await expect(page.locator(dataCells)).toHaveText(cells);
  await page.reload();
  await expect(page.locator('#source')).toHaveValue(source);
  await page.locator('#mode-view').click();
  await expect(page.locator(dataCells)).toHaveText(cells);

  await page.locator('#share-values').check();
  await page.locator('#share').click();
  await expect(page).toHaveURL(/&in=.*&s=/);
  const recipient = await browser.newPage();
  await recipient.goto(page.url());
  await expect(recipient.locator('output')).toHaveText(['7', '23']);
  await expect(recipient.locator(dataCells)).toHaveText(cells);
  for (const width of [390, 375, 320]) {
    await recipient.setViewportSize({ width, height: 720 });
    expect(await recipient.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  const table = recipient.locator('.active-table-scroll');
  expect(await table.evaluate(el => {
    el.scrollLeft = el.scrollWidth;
    return el.scrollLeft;
  })).toBeGreaterThan(0);
  await recipient.locator('#reset-values').click();
  await expect(recipient.locator('output')).toHaveText(['1', '0']);
  await expect(recipient.locator(dataCells)).toHaveCount(0);
  await recipient.close();
});
