import { expect, test } from '@playwright/test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';
import { readFile } from 'node:fs/promises';

let server: ViteDevServer;
test.beforeAll(async () => { server = await createPlaygroundServer(); await server.listen(); });
test.afterAll(async () => { await server?.close(); });

// #86: native checkbox groups bound to an array input.
test('checkbox groups work from the keyboard, name their boxes and stay independent per mount at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(server.resolvedUrls!.local[0]! + '?playground');
  const source = (await readFile(new URL('../examples/order-extras.md', import.meta.url), 'utf8'))
    .replace('[Gift wrap (+{{value}})]', '[Gift wrap (+{{value}}) — Подарочная упаковка 🎁 with a long description of the wrapping]');
  const paths = {
    remark: '/@fs' + new URL('../packages/remark/src/index.ts', import.meta.url).pathname,
    runtime: '/@fs' + new URL('../packages/runtime/src/index.ts', import.meta.url).pathname,
  };
  await page.evaluate(async ({ paths, source }) => {
    const { renderActive } = await import(paths.remark) as typeof import('../packages/remark/src/index.js');
    const { mount } = await import(paths.runtime) as typeof import('../packages/runtime/src/index.js');
    for (const id of ['first', 'second']) {
      const root = document.createElement('div');
      root.id = id;
      root.innerHTML = renderActive(source).html;
      document.body.append(root);
      (window as unknown as Record<string, unknown>)[id] = mount(root);
    }
  }, { paths, source });
  const first = page.locator('#first').getByRole('group', { name: 'Extras for each parcel' });
  const second = page.locator('#second').getByRole('group', { name: 'Extras for each parcel' });
  const total = page.locator('#first output[data-active-value="total"]');
  await expect(first.getByRole('checkbox', { name: 'Insurance (+6)' })).toBeChecked();
  await expect(first.getByRole('checkbox', { name: 'Tracking (+3)' })).toBeChecked();
  await expect(first.getByRole('checkbox', { name: 'Express delivery (+12)' })).not.toBeChecked();
  await expect(total).toHaveText('24');

  // Tab moves between boxes; Space toggles the focused one.
  await first.getByRole('checkbox', { name: 'Insurance (+6)' }).focus();
  await page.keyboard.press('Space');
  await expect(first.getByRole('checkbox', { name: 'Insurance (+6)' })).not.toBeChecked();
  await expect(total).toHaveText('18');
  await expect(page.locator('#first')).toContainText('The parcels are not insured.');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(first.getByRole('checkbox', { name: 'Express delivery (+12)' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(total).toHaveText('30');
  expect(await page.evaluate(() => [...(window as unknown as { first: { session: { allInputValues(): Map<string, unknown> } } }).first.session.allInputValues()]))
    .toEqual([['parcels', 1], ['extras', [3, 12]]]);
  // Clicking the label text toggles its box.
  await first.getByText(/^Gift wrap/).click();
  await expect(first.getByRole('checkbox', { name: /^Gift wrap/ })).toBeChecked();
  await expect(total).toHaveText('34');

  // The second mount of the same document is untouched.
  await expect(second.getByRole('checkbox', { name: 'Insurance (+6)' })).toBeChecked();
  await expect(page.locator('#second output[data-active-value="total"]')).toHaveText('24');

  // Reset restores the authored default.
  await page.evaluate(() => (window as unknown as { first: { resetInputs(): void } }).first.resetInputs());
  await expect(first.getByRole('checkbox', { name: 'Insurance (+6)' })).toBeChecked();
  await expect(first.getByRole('checkbox', { name: /^Gift wrap/ })).not.toBeChecked();
  await expect(total).toHaveText('24');
  expect(await first.evaluate(group => group.scrollWidth <= group.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('numeric checkboxes share one setting, persist independently and reset in the Playground (#558)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(server.resolvedUrls!.local[0]! + '?playground');
  await page.locator('#mode-edit').click();
  await page.locator('#source').fill('```calc\ninput x = 1\ninput y = 0\n```\n\n:checkbox[Inflation]{input=x}\n\n' +
    ':::checkboxes[Settings]\n::checkbox[Adjust prices]{input=x}\n::checkbox[Fees]{input=y}\n:::\n\n:value[x + y]');
  await page.locator('#mode-view').click();
  const first = page.getByRole('checkbox', { name: 'Inflation' });
  const group = page.getByRole('group', { name: 'Settings' });
  const peer = group.getByRole('checkbox', { name: 'Adjust prices' });
  const fees = group.getByRole('checkbox', { name: 'Fees' });
  await expect(first).toBeChecked();
  await first.press('Space');
  await expect(peer).not.toBeChecked();
  await expect(page.locator('#doc output')).toHaveText('0');
  await first.press('Tab');
  await expect(peer).toBeFocused();
  await peer.press('Tab');
  await expect(fees).toBeFocused();
  await fees.press('Space');
  await expect(page.locator('#doc output')).toHaveText('1');
  await page.reload();
  await page.locator('#mode-view').click();
  await expect(fees).toBeChecked();
  await expect(first).not.toBeChecked();
  await page.locator('#reset-values').click();
  await expect(first).toBeChecked();
  await expect(peer).toBeChecked();
  await expect(fees).not.toBeChecked();
});
