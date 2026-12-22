import { expect, test } from '@playwright/test';
import { createPlaygroundServer } from './playground-server';

test('keyboard actions read the accepted snapshot and announce rejected changes', async ({ page }) => {
  test.setTimeout(60_000);
  const server = await createPlaygroundServer();
  try {
    await server.listen();
    await page.goto(server.resolvedUrls!.local[0]! + '?playground');
    await page.locator('#mode-edit').click();
    await page.locator('#source').fill('```calc\ninput a = 2\ninput b = 0\ninput year = 2026 in 1900..2100\ninput diff = 0\n```\n\n' +
      '::edit[Year]{input=year apply="{diff: event.value - year}"}\n\nYear change: :value[diff]\n\n' +
      '::edit[A]{input=a apply="{b: event.value * 10 + 7}"}\n\n::edit[B]{input=b min=0 max=100}\n\n' +
      '::button[Swap]{apply="{a: b, b: a}"}\n\n::button[Too large]{apply="{a: 0, b: 101}"}');
    await page.locator('#mode-view').click();
    const year = page.getByRole('spinbutton', { name: 'Year', exact: true });
    await year.selectText();
    await year.pressSequentially('2027');
    await expect(year).toHaveValue('2027');
    await expect(page.getByText('Year change: 1', { exact: true })).toBeVisible();
    const a = page.getByRole('spinbutton', { name: 'A', exact: true });
    const b = page.getByRole('spinbutton', { name: 'B', exact: true });
    await a.fill('5');
    await expect(b).toHaveValue('57');
    await a.fill('10');
    await expect(a).toHaveValue('10');
    await expect(b).toHaveValue('57');
    await expect(a).toHaveAccessibleDescription(/last accepted value/);
    await a.fill('');
    await page.getByRole('button', { name: 'Swap', exact: true }).press('Enter');
    await expect(a).toHaveValue('57');
    await expect(b).toHaveValue('5');
    const invalid = page.getByRole('button', { name: 'Too large', exact: true });
    await invalid.press('Space');
    await expect(invalid).toHaveAccessibleDescription(/No changes applied/);
    await expect(a).toHaveValue('57');
    await expect(b).toHaveValue('5');
  } finally {
    await server.close();
  }
});
