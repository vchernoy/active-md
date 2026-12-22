import { expect, test } from '@playwright/test';
import { createPlaygroundServer } from './playground-server';

test('a missing clipboard offers keyboard-accessible manual copying without sharing the draft', async ({ page }) => {
  const server = await createPlaygroundServer();
  try {
    await server.listen();
    await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
    await page.goto(server.resolvedUrls!.local[0]! + '?playground');
    await page.locator('#mode-edit').click();
    await page.locator('#source').fill('Private draft');
    const button = page.getByRole('button', { name: 'Copy AI instructions' });
    await button.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Copy AI instructions' });
    const prompt = dialog.getByRole('textbox');
    await expect(prompt).toBeFocused();
    await expect(prompt).toHaveValue(/https:\/\/activemd\.app\/llms\.txt/);
    await expect(prompt).not.toHaveValue(/Private draft/);
    await prompt.press('Escape');
    await expect(button).toBeFocused();
    await button.click();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#source')).toHaveValue('Private draft');
  } finally {
    await server.close();
  }
});
