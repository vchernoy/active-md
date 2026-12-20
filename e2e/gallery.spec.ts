import { expect, test } from '@playwright/test';
import { createPlaygroundServer } from './playground-server';

test('browse examples by keyboard, reset, edit and return on a narrow screen', async ({ context }) => {
  test.setTimeout(60_000);
  const server = await createPlaygroundServer();
  try {
    await server.listen();
    const home = server.resolvedUrls!.local[0]!;
    const author = await context.newPage();
    await author.setViewportSize({ width: 375, height: 720 });
    await author.goto(home + '?example=api-throughput');
    await author.locator('#mode-edit').click();
    await author.locator('#source').fill('Unsaved changes');
    const [page] = await Promise.all([
      context.waitForEvent('page'),
      author.getByRole('link', { name: /Explore interactive examples/ }).press('Enter'),
    ]);
    await expect(author.locator('#source')).toHaveValue('Unsaved changes');
    await page.setViewportSize({ width: 375, height: 720 });
    await expect(page).toHaveURL(home + 'gallery.html');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    for (const id of ['api-throughput', 'fees-over-time', 'percent-quiz', 'etf-portfolio', 'lot-editor', 'mortgage-modules', 'compare-offers', 'real-growth']) {
      const link = page.locator(`h2 a[href="./?example=${id}"]`);
      const title = await link.innerText();
      await link.press('Enter');
      await expect(page).toHaveURL(home + '?example=' + id);
      await expect(page.locator('#doc h1')).toHaveText(title);
      if (id === 'api-throughput') {
        const slider = page.getByRole('slider', { name: 'Concurrent requests' });
        await slider.press('ArrowRight');
        await expect(slider).toHaveValue('2');
        await page.locator('#reset-values').click();
        await expect(slider).toHaveValue('1');
      }
      await page.locator('#mode-edit').press('Enter');
      expect(await page.locator('#source').inputValue()).toContain('# ' + title);
      await page.goBack();
      await expect(page).toHaveURL(home + 'gallery.html');
    }
  } finally {
    await server.close();
  }
});
