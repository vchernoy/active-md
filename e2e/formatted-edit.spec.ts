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

test('step buttons step with the mouse, repeat while held, stay out of Tab order and the accessibility tree (#197)', async ({ page }) => {
  const { build } = await import('vite');
  const bundle = await build({ configFile: false, logLevel: 'silent', build: { write: false,
    lib: { entry: new URL('../packages/runtime/src/index.ts', import.meta.url).pathname, name: 'ActiveRuntime', formats: ['iife'] },
    rollupOptions: { output: { inlineDynamicImports: true } },
  } });
  const outputs = Array.isArray(bundle) ? bundle : [bundle];
  const code = outputs.flatMap(output => 'output' in output ? output.output : []).find(output => output.type === 'chunk');
  if (!code || code.type !== 'chunk') throw new Error('No runtime browser bundle');
  const source = '```calc\ninput contribution = 5000 in 0..100000\ninput years = 18 in 0..50\n```\n\n'
    + '::edit[Yearly contribution]{input=contribution format=int step=500}\n\n::edit[Years]{input=years}\n\nAfter.';
  const rendered = renderActive(source, { locale: 'en-US' });
  expect(rendered.messages).toEqual([]);
  await page.setContent(`<!doctype html><style>${style}</style>${rendered.html}`);
  await page.addScriptTag({ content: code.code });
  await page.evaluate(() => (window as unknown as { ActiveRuntime: { mount(root: HTMLElement, options: { locale: string }): unknown } }).ActiveRuntime.mount(document.body, { locale: 'en-US' }));

  const box = page.getByRole('spinbutton', { name: 'Yearly contribution' });
  const up = page.locator('.active-step-up'), down = page.locator('.active-step-down');
  // The buttons sit inside the box's right edge.
  const [b, u, d] = await Promise.all([box.boundingBox(), up.boundingBox(), down.boundingBox()]);
  expect(u!.x + u!.width).toBeLessThanOrEqual(b!.x + b!.width);
  expect(u!.x).toBeGreaterThan(b!.x + b!.width / 2);
  expect(u!.y + u!.height).toBeLessThanOrEqual(d!.y + 1);

  // With a mouse the arrows show only while the box is hovered or focused, like a number box's.
  await page.mouse.move(0, 0);
  await expect(up).toBeHidden();
  await box.hover();
  await expect(up).toBeVisible();
  await up.click();
  await expect(box).toHaveValue('5,500');
  await expect(box).toBeFocused();
  await page.mouse.move(0, 0);
  await expect(up).toBeVisible();
  await box.hover();
  await down.click();
  await down.click();
  await expect(box).toHaveValue('4,500');

  await up.hover();
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
  const held = Number((await box.inputValue()).replace(/,/g, ''));
  expect(held).toBeGreaterThanOrEqual(6000);
  await page.waitForTimeout(300);
  expect(Number((await box.inputValue()).replace(/,/g, ''))).toBe(held);

  // Tab goes from the formatted box straight to the next control; the buttons are not in the accessibility tree.
  await box.focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('spinbutton', { name: 'Years' })).toBeFocused();
  expect(await page.getByRole('button').count()).toBe(0);

  await box.fill('100,000');
  await expect(up).toBeDisabled();
  await expect(down).toBeEnabled();
});

test('the wheel or a trackpad steps a focused formatted box and scrolls past an unfocused one', async ({ page }) => {
  const { build } = await import('vite');
  const bundle = await build({ configFile: false, logLevel: 'silent', build: { write: false,
    lib: { entry: new URL('../packages/runtime/src/index.ts', import.meta.url).pathname, name: 'ActiveRuntime', formats: ['iife'] },
    rollupOptions: { output: { inlineDynamicImports: true } },
  } });
  const code = (Array.isArray(bundle) ? bundle : [bundle]).flatMap(output => 'output' in output ? output.output : []).find(output => output.type === 'chunk');
  if (!code || code.type !== 'chunk') throw new Error('No runtime browser bundle');
  const rendered = renderActive('```calc\ninput n = 5000 in 0..100000\n```\n\n::edit[Amount]{input=n format=int step=500}', { locale: 'en-US' });
  await page.setContent(`<!doctype html><style>${style} body { height: 3000px; }</style>${rendered.html}`);
  await page.addScriptTag({ content: code.code });
  await page.evaluate(() => (window as unknown as { ActiveRuntime: { mount(root: HTMLElement, options: { locale: string }): unknown } }).ActiveRuntime.mount(document.body, { locale: 'en-US' }));
  const box = page.getByRole('spinbutton', { name: 'Amount' });

  // Unfocused: the wheel scrolls the page and leaves the value alone.
  await box.hover();
  await page.mouse.wheel(0, 100);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expect(box).toHaveValue('5,000');

  await page.evaluate(() => window.scrollTo(0, 0));
  await box.focus();
  await box.hover();
  await page.mouse.wheel(0, -40);
  await expect(box).toHaveValue('5,500');
  await page.mouse.wheel(0, 40);
  await page.mouse.wheel(0, 40);
  await expect(box).toHaveValue('4,500');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('a tap on a step button steps without focusing the box, so no phone keyboard opens (#197)', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 700 } });
  const page = await context.newPage();
  const { build } = await import('vite');
  const bundle = await build({ configFile: false, logLevel: 'silent', build: { write: false,
    lib: { entry: new URL('../packages/runtime/src/index.ts', import.meta.url).pathname, name: 'ActiveRuntime', formats: ['iife'] },
    rollupOptions: { output: { inlineDynamicImports: true } },
  } });
  const code = (Array.isArray(bundle) ? bundle : [bundle]).flatMap(output => 'output' in output ? output.output : []).find(output => output.type === 'chunk');
  if (!code || code.type !== 'chunk') throw new Error('No runtime browser bundle');
  const rendered = renderActive('```calc\ninput n = 5000 in 0..100000\n```\n\n::edit[Amount]{input=n format=int step=500}', { locale: 'en-US' });
  await page.setContent(`<!doctype html><style>${style}</style>${rendered.html}`);
  await page.addScriptTag({ content: code.code });
  await page.evaluate(() => (window as unknown as { ActiveRuntime: { mount(root: HTMLElement, options: { locale: string }): unknown } }).ActiveRuntime.mount(document.body, { locale: 'en-US' }));
  const box = page.getByRole('spinbutton', { name: 'Amount' });
  await page.locator('.active-step-up').tap();
  await expect(box).toHaveValue('5,500');
  await expect(box).not.toBeFocused();
  await context.close();
});

test('inline boxes on consecutive list lines keep a gap instead of touching borders', async ({ page }) => {
  const { build } = await import('vite');
  const bundle = await build({ configFile: false, logLevel: 'silent', build: { write: false,
    lib: { entry: new URL('../packages/runtime/src/index.ts', import.meta.url).pathname, name: 'ActiveRuntime', formats: ['iife'] },
    rollupOptions: { output: { inlineDynamicImports: true } },
  } });
  const outputs = Array.isArray(bundle) ? bundle : [bundle];
  const code = outputs.flatMap(output => 'output' in output ? output.output : []).find(output => output.type === 'chunk');
  if (!code || code.type !== 'chunk') throw new Error('No runtime browser bundle');
  // The API throughput example's list: one inline box per item, taller than a line of text.
  const list = '```calc\ninput records = 1000000 in 1..100000000\ninput pageSize = 100 in 1..10000\ninput latency = 200 in 1..5000\ninput limit = 20 in 1..1000\n```\n\n'
    + '- Records: :edit[Records]{input=records step=1 format=int}\n- Records/request: :edit[Per request]{input=pageSize step=1 format=int}\n'
    + '- Latency (ms): :edit[Latency]{input=latency step=1}\n- Rate limit: :edit[Rate limit]{input=limit step=1 format=int}';
  const rendered = renderActive(list, { locale: 'en-US' });
  expect(rendered.messages).toEqual([]);
  for (const zoom of [1, 1.5]) {
    await page.setContent(`<style>${style} body { zoom: ${zoom}; }</style>${rendered.html}`);
    await page.addScriptTag({ content: code.code });
    await page.evaluate(() => (window as unknown as { ActiveRuntime: { mount(root: HTMLElement, options: { locale: string }): unknown } }).ActiveRuntime.mount(document.body, { locale: 'en-US' }));
    const boxes = await page.locator('li input').evaluateAll(inputs => inputs.map(input => input.getBoundingClientRect()).map(r => ({ top: r.top, bottom: r.bottom })));
    expect(boxes).toHaveLength(4);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.top - boxes[i - 1]!.bottom).toBeGreaterThanOrEqual(3);
  }
});
