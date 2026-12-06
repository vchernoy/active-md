import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { renderActive } from '../packages/remark/src/index';

const style = readFileSync(new URL('../packages/runtime/style.css', import.meta.url), 'utf8');
const md = '```calc\ninput balance = 1500000 in 0..100000000\nresult = balance * 2\n```\n\n'
  + '::edit[Balance]{input=balance format=int}\n\n::slider[Balance]{input=balance step=500000}\n\nTwice: :value[result]{format=int}';

test('a formatted box groups digits, reads typed text, steps with arrows and syncs a slider', async ({ page }) => {
  const { build } = await import('vite');
  const bundle = await build({ configFile: false, logLevel: 'silent', build: { write: false,
    lib: { entry: new URL('../packages/runtime/src/index.ts', import.meta.url).pathname, name: 'ActiveRuntime', formats: ['iife'] },
    rollupOptions: { output: { inlineDynamicImports: true } },
  } });
  const outputs = Array.isArray(bundle) ? bundle : [bundle];
  const code = outputs.flatMap(output => 'output' in output ? output.output : []).find(output => output.type === 'chunk');
  if (!code || code.type !== 'chunk') throw new Error('No runtime browser bundle');
  const rendered = renderActive(md, { locale: 'ru-RU' });
  expect(rendered.messages).toEqual([]);
  await page.setContent(`<style>${style}</style>${rendered.html}`);
  await page.addScriptTag({ content: code.code });
  await page.evaluate(() => (window as unknown as { ActiveRuntime: { mount(root: HTMLElement, options: { locale: string }): unknown } }).ActiveRuntime.mount(document.body, { locale: 'ru-RU' }));

  const box = page.getByRole('spinbutton', { name: 'Balance' });
  const result = page.locator('output[data-active-value="result"]');
  const group = (text: string) => text.replace(/[  ]/g, ' ');
  expect(group(await box.inputValue())).toBe('1 500 000');
  // The whole bound fits without clipping.
  await box.fill('100 000 000');
  expect(await box.evaluate((el: HTMLInputElement) => el.scrollWidth <= el.clientWidth)).toBe(true);

  await box.fill('2500000');
  await box.press('Tab');
  expect(group(await box.inputValue())).toBe('2 500 000');
  expect(group(await result.textContent() ?? '')).toBe('5 000 000');

  await box.focus();
  await box.press('ArrowUp');
  expect(group(await box.inputValue())).toBe('2 500 001');
  await expect(box).toHaveAttribute('aria-valuenow', '2500001');

  await page.locator('input[type="range"]').fill('3000000');
  expect(group(await box.inputValue())).toBe('3 000 000');

  await box.fill('много');
  await expect(box).toHaveAttribute('aria-invalid', 'true');
  expect(group(await result.textContent() ?? '')).toBe('6 000 000');
});
