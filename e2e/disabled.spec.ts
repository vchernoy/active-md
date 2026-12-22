import { expect, test } from '@playwright/test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';

let server: ViteDevServer;
test.beforeAll(async () => { server = await createPlaygroundServer(); await server.listen(); });
test.afterAll(async () => { await server?.close(); });

test('disabled edits, steppers and sliders skip tab order and preserve the last value', async ({ page }) => {
  await page.goto(server.resolvedUrls!.local[0]! + '?playground');
  const source = [
    '```calc', 'input enabled = 0 in 0..1', 'input amount = 5 in 0..10', '```', '',
    ':checkbox[Use amount]{input=enabled}', '',
    ':edit[Amount]{input=amount format=int prefix="$" help="Enter a whole amount." disabled="not enabled"}', '',
    '::slider[Slide]{input=amount step=1 disabled="not enabled"}',
  ].join('\n');
  const paths = {
    remark: '/@fs' + new URL('../packages/remark/src/index.ts', import.meta.url).pathname,
    runtime: '/@fs' + new URL('../packages/runtime/src/index.ts', import.meta.url).pathname,
  };
  await page.evaluate(async ({ paths, source }) => {
    const { renderActive } = await import(paths.remark) as typeof import('../packages/remark/src/index.js');
    const { mount } = await import(paths.runtime) as typeof import('../packages/runtime/src/index.js');
    const root = document.createElement('div');
    root.id = 'demo562';
    root.innerHTML = renderActive(source).html + '<button>Continue</button>';
    document.body.append(root);
    mount(root);
  }, { paths, source });
  const root = page.locator('#demo562');
  const checkbox = root.getByRole('checkbox');
  const edit = root.getByRole('spinbutton');
  const slider = root.getByRole('slider');
  await expect(edit).toBeDisabled();
  await expect(edit).toHaveAccessibleDescription("$ Enter a whole amount.");
  await expect(slider).toBeDisabled();
  await checkbox.focus();
  await page.keyboard.press('Tab');
  await expect(root.getByText('Continue')).toBeFocused();
  await checkbox.press('Space');
  await expect(edit).toBeEnabled();
  await expect(edit).toHaveAccessibleDescription("$ Enter a whole amount.");
  await expect(slider).toBeEnabled();
  await edit.press('ArrowUp');
  await expect(slider).toHaveValue('6');
  await checkbox.uncheck();
  await expect(root.locator('.active-step-up')).toBeDisabled();
  await expect(root.locator('.active-step-down')).toBeDisabled();
  await checkbox.check();
  await expect(edit).toHaveValue('6');
});
