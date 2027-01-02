import { expect, test } from '@playwright/test';
import { renderActive } from '../packages/remark/src/index';

// #217/#234: the browser runtime finds block placeholders with the same scanner as the server.
test('Calc blocks and quoted strings in placeholders recompute when their input changes', async ({ page }) => {
  const { build } = await import('vite');
  const bundle = await build({ configFile: false, build: { write: false,
    lib: { entry: new URL('../packages/runtime/src/index.ts', import.meta.url).pathname, name: 'ActiveRuntime', formats: ['iife'] },
    rollupOptions: { output: { inlineDynamicImports: true } },
  } });
  const outputs = Array.isArray(bundle) ? bundle : [bundle];
  const code = outputs.flatMap(output => 'output' in output ? output.output : []).find(output => output.type === 'chunk');
  if (!code || code.type !== 'chunk') throw new Error('No runtime browser bundle');
  const binding = '{{ if s == "a|}b" then x else 0 | fixed:2 }}';
  const source = '```calc\ninput x = 3\ns = "a|}b"\n```\n\n:input[x]\n\n$y = {{ { d = x * 2; d + 1 } }}, x^{{{x}}+1}$'
    + '\n\n$' + binding + '$'
    + '\n\n$' + String.raw`\sqrt{{\text{"}}} + \text{"} + ` + binding + '$'
    + '\n\n:::bars[Title]\n::bar[Live ' + binding + ']{value=1}\n:::';
  const result = renderActive(source, { locale: 'en-US' });
  expect(result.messages).toEqual([]);
  await page.setContent(result.html);
  await expect(page.locator('math').nth(0)).toContainText('7');
  await expect(page.locator('math').nth(1)).toContainText('3.00');
  await expect(page.locator('math').nth(2)).toContainText('3.00');
  await expect(page.locator('.active-chart-label')).toContainText('Live 3.00');
  await page.addScriptTag({ content: code.code });
  await page.evaluate(() => (window as unknown as { ActiveRuntime: { mount(root: HTMLElement): unknown } }).ActiveRuntime.mount(document.body));
  await page.locator('input').fill('10');
  await expect(page.locator('math').nth(0)).toContainText('21');
  await expect(page.locator('math').nth(1)).toContainText('10.00');
  await expect(page.locator('math').nth(2)).toContainText('10.00');
  await expect(page.locator('.active-chart-label')).toContainText('Live 10.00');
  await expect(page.locator('math msup')).toContainText('10+1');
  await expect(page.locator('.katex-error')).toHaveCount(0);
});
