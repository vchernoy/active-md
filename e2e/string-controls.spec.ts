import { expect, test, type Page } from '@playwright/test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';

let server: ViteDevServer;
test.beforeAll(async () => {
  server = await createPlaygroundServer();
  await server.listen();
});
test.afterAll(async () => { await server?.close(); });

async function preview(page: Page, calc: string, controls: string) {
  await page.goto(server.resolvedUrls!.local[0]! + '?playground');
  await page.locator('#mode-edit').click();
  await page.locator('#source').fill('```calc\n' + calc + '\n```\n\n' + controls);
  await page.locator('#mode-view').click();
  await expect(page.locator('#share-ai')).toBeEnabled();
  return page.locator('#doc');
}

test('string select, single listbox and radio keep empty and numeric-looking options distinct', async ({ page }) => {
  const options = '\n::option[Padded]{value=001}\n::option[One]{value=1}\n::option[Blank]{value=""}\n:::\n\n';
  const doc = await preview(page, 'input code = "001" in ["001", "1", ""]\ninput previous = ""',
    ':::select[Code]{input=code apply="{previous: code}"}' + options +
    ':::radio[Choices]{input=code}' + options +
    ':::select[List]{input=code size=3}' + options +
    ':value[code] :value[previous]');
  const combo = doc.getByRole('combobox', { name: 'Code' });
  const list = doc.getByRole('listbox', { name: 'List' });
  await expect(doc.getByRole('radio', { name: 'Padded' })).toBeChecked();
  await combo.selectOption({ label: 'One' });
  await expect(doc.locator('output')).toHaveText(['1', '001']);
  await expect(list.locator('option:checked')).toHaveText('One');
  await doc.getByRole('radio', { name: 'Blank' }).check();
  await expect(combo.locator('option:checked')).toHaveText('Blank');
  await expect(doc.locator('output')).toHaveText(['', '001']);
  await list.selectOption({ label: 'Padded' });
  await expect(doc.getByRole('radio', { name: 'Padded' })).toBeChecked();
  await expect(doc.locator('output')).toHaveText(['001', '001']);
});

test('string checkbox group and multi-select share an array across apply, reload and reset', async ({ page }) => {
  const doc = await preview(page, 'input funds = ["VOO"] in ["VOO", "SPY"]\ninput count = 1',
    ':::checkbox[Funds]{input=funds apply="{count: len(event.value)}"}\n::option[Vanguard]{value=VOO}\n::option[State Street]{value=SPY}\n:::\n\n' +
    ':::select[Tickers]{input=funds multiple size=2}\n::option[SPY]{value=SPY}\n::option[VOO]{value=VOO}\n:::\n\n' +
    ':value[count] :value[len(funds)]');
  const spy = doc.getByRole('checkbox', { name: 'State Street' });
  const voo = doc.getByRole('checkbox', { name: 'Vanguard' });
  const list = doc.getByRole('listbox', { name: 'Tickers' });
  await spy.press('Space');
  await expect(list.locator('option:checked')).toHaveText(['SPY', 'VOO']);
  await expect(doc.locator('output')).toHaveText(['2', '2']);
  await list.selectOption([]);
  await expect(voo).not.toBeChecked();
  await expect(spy).not.toBeChecked();
  await expect(doc.locator('output')).toHaveText(['2', '0']);
  await list.selectOption({ label: 'SPY' });
  await page.reload();
  await page.locator('#mode-view').click();
  await expect(page.locator('#share-ai')).toBeEnabled();
  await expect(spy).toBeChecked();
  await expect(voo).not.toBeChecked();
  await page.locator('#reset-values').click();
  await expect(list.locator('option:checked')).toHaveText(['VOO']);
  await expect(doc.locator('output')).toHaveText(['1', '1']);
});

test('text edit preserves a rejected draft and only updates its peers and apply targets on acceptance', async ({ page }) => {
  const doc = await preview(page, 'input text = "A" in string[1..3]\ninput copy = ""',
    '::edit[Code]{input=text apply="{copy: event.value}"}\n\n:edit[Mirror]{input=text}\n\n:value[copy]');
  const edit = doc.getByRole('textbox', { name: 'Code' });
  const mirror = doc.getByRole('textbox', { name: 'Mirror' });
  await edit.fill(' Ж😀');
  await expect(mirror).toHaveValue(' Ж😀');
  await expect(doc.locator('output')).toHaveJSProperty('textContent', ' Ж😀');
  await edit.fill('1234');
  await edit.blur();
  await expect(edit).toHaveAttribute('aria-invalid', 'true');
  await expect(edit).toHaveValue('1234');
  await expect(mirror).toHaveValue(' Ж😀');
  await expect(doc.locator('output')).toHaveJSProperty('textContent', ' Ж😀');
  await edit.fill('<b>');
  await expect(edit).not.toHaveAttribute('aria-invalid', 'true');
  await expect(doc.locator('output')).toHaveText('<b>');
  await page.locator('#reset-values').click();
  await expect(edit).toHaveValue('A');
  await expect(mirror).toHaveValue('A');
});
