import { expect, test } from '@playwright/test';
import { renderActive } from '../packages/remark/src/index';

// #217/#234: the browser runtime finds block placeholders with the same scanner as the server.
test('a Calc block in a math placeholder recomputes when its input changes', async ({ page }) => {
  const { build } = await import('vite');
  const bundle = await build({ configFile: false, build: { write: false,
    lib: { entry: new URL('../packages/runtime/src/index.ts', import.meta.url).pathname, name: 'ActiveRuntime', formats: ['iife'] },
    rollupOptions: { output: { inlineDynamicImports: true } },
  } });
  const outputs = Array.isArray(bundle) ? bundle : [bundle];
  const code = outputs.flatMap(output => 'output' in output ? output.output : []).find(output => output.type === 'chunk');
  if (!code || code.type !== 'chunk') throw new Error('No runtime browser bundle');
  const source = '```calc\ninput x = 3\n```\n\n:input[x]\n\n$y = {{ { d = x * 2; d + 1 } }}, x^{{{x}}+1}$';
  const result = renderActive(source);
  expect(result.messages).toEqual([]);
  await page.setContent(result.html);
  await expect(page.locator('math')).toContainText('7');
  await page.addScriptTag({ content: code.code });
  await page.evaluate(() => (window as unknown as { ActiveRuntime: { mount(root: HTMLElement): unknown } }).ActiveRuntime.mount(document.body));
  await page.locator('input').fill('10');
  await expect(page.locator('math')).toContainText('21');
  await expect(page.locator('math msup')).toContainText('10+1');
  await expect(page.locator('.katex-error')).toHaveCount(0);
});
