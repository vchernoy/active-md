import { expect, test } from '@playwright/test';
import { createPlaygroundServer } from './playground-server';

test('edit descriptions stay with their own controls through formatting, validation and stepping', async ({ page }) => {
  test.setTimeout(60_000);
  const server = await createPlaygroundServer();
  try {
    await server.listen();
    await page.goto(server.resolvedUrls!.local[0]! + '?playground');
    await page.locator('#mode-edit').click();
    await page.locator('#source').fill('```calc\ninput cost = 10 in 0..100\n```\n\n'
      + 'Inline :edit[Percent]{input=cost suffix="%" help="Whole percentages."}\n\n'
      + '::edit[Cost]{input=cost prefix="$" suffix=" per year" format=fixed:2 step=1 help="Include recurring fees."}\n\n'
      + '::edit[Other]{input=cost help="' + 'w'.repeat(90) + '"}\n\n'
      + '::slider[Cost slider]{input=cost step=1}');
    await page.locator('#mode-view').click();
    const cost = page.getByRole('spinbutton', { name: 'Cost', exact: true });
    const percent = page.getByRole('spinbutton', { name: 'Percent', exact: true });
    await expect(cost).toHaveAccessibleDescription('$ per year Include recurring fees.');
    await expect(percent).toHaveAccessibleDescription('% Whole percentages.');
    for (const width of [1024, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const left = await page.locator('.active-control-group input').evaluateAll(all => all.map(el => el.getBoundingClientRect().left));
      expect(left).toHaveLength(3);
      expect(Math.max(...left) - Math.min(...left)).toBeLessThan(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await cost.fill('101');
    await expect(cost).toHaveAccessibleDescription(/Include recurring fees\. .*100/);
    await cost.fill('11');
    await cost.press('ArrowUp');
    await expect(percent).toHaveValue('12');
    await expect(cost).toHaveAccessibleDescription('$ per year Include recurring fees.');
    await expect(page.locator('.active-step-up')).toBeAttached();
  } finally {
    await server.close();
  }
});
