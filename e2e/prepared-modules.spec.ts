import { expect, test } from '@playwright/test';
import { prepareModules } from '@vchernoy/calc';
import { renderActive } from '../packages/remark/src/index';

test('a shared public dataset survives HTML serialization and drives a bound calculator', async ({ page }) => {
  const modules = prepareModules([
    { name: 'market', kind: 'value', value: { prices: [10, 15], note: '"><img src="bad">' } },
    { name: 'fund', kind: 'calc', source: `import market
      input units = 1
      value = units * market.prices[1]
      export {value}` },
  ]);
  if (!modules.ok) throw new Error('invalid market fixture');
  const source = [
    '```calc', 'input shares = 2', 'module portfolio = fund with {units: shares}', '```',
    '', '::edit[Shares]{input=shares}', '', 'Total = :value[portfolio.value]', '', ':value[market.note]',
  ].join('\n');
  const rendered = renderActive(source, { modules });
  expect(rendered.messages).toEqual([]);
  await page.setContent(rendered.html);
  await expect(page.getByText('Total = 30')).toBeVisible();
  await expect(page.locator('img')).toHaveCount(0);

  const { build } = await import('vite');
  const bundle = await build({ configFile: false, build: { write: false,
    lib: { entry: new URL('../packages/runtime/src/index.ts', import.meta.url).pathname, name: 'ActiveRuntime', formats: ['iife'] },
    rollupOptions: { output: { inlineDynamicImports: true } },
  } });
  const outputs = Array.isArray(bundle) ? bundle : [bundle];
  const code = outputs.flatMap(output => 'output' in output ? output.output : []).find(output => output.type === 'chunk');
  if (!code || code.type !== 'chunk') throw new Error('No runtime browser bundle');
  await page.addScriptTag({ content: code.code });
  await page.evaluate(() => {
    const runtime = (window as unknown as { ActiveRuntime: typeof import('../packages/runtime/src/index') }).ActiveRuntime;
    runtime.mount(document.body);
  });
  await page.getByRole('spinbutton', { name: 'Shares' }).fill('4');
  await expect(page.getByText('Total = 60')).toBeVisible();
  await expect(page.locator('img')).toHaveCount(0);
});
