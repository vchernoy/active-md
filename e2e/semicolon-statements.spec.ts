import { expect, test } from '@playwright/test';
import { renderActive } from '../packages/remark/src/index';

test('semicolon-separated inputs and definitions render defaults and update live', async ({ page }) => {
  const { build } = await import('vite');
  const bundle = await build({ configFile: false, build: { write: false,
    lib: { entry: new URL('../packages/runtime/src/index.ts', import.meta.url).pathname, name: 'ActiveRuntime', formats: ['iife'] },
    rollupOptions: { output: { inlineDynamicImports: true } },
  } });
  const outputs = Array.isArray(bundle) ? bundle : [bundle];
  const code = outputs.flatMap(output => 'output' in output ? output.output : []).find(output => output.type === 'chunk');
  if (!code || code.type !== 'chunk') throw new Error('No runtime browser bundle');
  const rendered = renderActive('```calc\ninput n = 5 in 0..10; x = n * 2; y = x + 1; // ignored = 99;\n```\n\n::edit[Count]{input=n}\n\nResult: :value[y]', { locale: 'en-US' });
  expect(rendered.messages).toEqual([]);
  await page.setContent(rendered.html);
  await expect(page.locator('[data-active-value="y"]')).toHaveText('11');
  await page.addScriptTag({ content: code.code });
  await page.evaluate(() => (window as unknown as { ActiveRuntime: { mount(root: HTMLElement, options: { locale: string }): unknown } }).ActiveRuntime.mount(document.body, { locale: 'en-US' }));
  await page.getByRole('spinbutton', { name: 'Count', exact: true }).fill('7');
  await expect(page.locator('[data-active-value="y"]')).toHaveText('15');
});
