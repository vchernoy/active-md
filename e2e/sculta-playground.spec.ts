import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';

let server: ViteDevServer;
let url: string;

test.beforeAll(async () => {
  server = await createPlaygroundServer({ sculta: true });
  await server.listen();
  url = server.resolvedUrls!.local[0]!;
});
test.afterAll(async () => { await server?.close(); });

test('Sculta loads only for the visible example and follows Calc dimensions', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'This test uses Chromium software WebGL.');
  const requests: string[] = [];
  const wasmRequests: string[] = [];
  page.on('request', request => {
    if (/sculta-viewer|\.wasm(?:\?|$)/.test(request.url())) requests.push(request.url());
    if (request.resourceType() === 'fetch' && /\.wasm(?:\?|$)/.test(request.url())) wasmRequests.push(request.url());
  });

  await page.goto(url);
  await expect(page.locator('#doc h1')).toBeVisible();
  expect(requests).toEqual([]);

  await page.goto(`${url}?example=sculta-plate`);
  await expect(page.getByRole('heading', { name: 'Design a mounting plate' })).toBeVisible();
  const canvas = page.locator('.sculta-plate canvas');
  const panel = page.locator('.sculta-plate');
  await expect(canvas).toHaveCount(0);
  expect(requests).toEqual([]);

  await page.getByRole('radio', { name: 'Show', exact: true }).check();
  await expect(canvas).toBeVisible();
  await expect(panel).toHaveAttribute('data-plate-dimensions', '80,40,6,8,20');
  const captured = await canvas.screenshot();
  expect(wasmRequests).toHaveLength(1);

  await page.getByRole('slider', { name: 'Thickness (mm)' }).fill('16');
  await expect(panel).toHaveAttribute('data-plate-dimensions', '80,40,16,8,20');
  expect((await canvas.screenshot()).equals(captured)).toBe(false);
  await page.getByRole('radio', { name: 'Hide', exact: true }).check();
  await expect(canvas).toBeHidden();
  await page.getByRole('slider', { name: 'Thickness (mm)' }).fill('12');
  await expect(panel).toHaveAttribute('data-plate-dimensions', '80,40,16,8,20');
  await page.getByRole('radio', { name: 'Show', exact: true }).check();
  await expect(panel).toHaveAttribute('data-plate-dimensions', '80,40,12,8,20');
  expect(wasmRequests).toHaveLength(1);
});

test('an edited Playground document can use the model template', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'This test uses Chromium software WebGL.');
  const example = await readFile(new URL('../examples/sculta-plate.md', import.meta.url), 'utf8');
  await page.goto(url);
  await page.locator('#mode-edit').click();
  await page.locator('#source').fill(example);
  await page.locator('#mode-view').click();
  await page.getByRole('radio', { name: 'Show', exact: true }).check();
  await expect(page.locator('.sculta-plate')).toHaveAttribute('data-plate-dimensions', '80,40,6,8,20');
});

test('a disabled host leaves the authored Sculta fence as code', async ({ page }) => {
  const disabled = await createPlaygroundServer({ sculta: false });
  try {
    await disabled.listen();
    const requests: string[] = [];
    page.on('request', request => { if (/sculta-viewer|\.wasm(?:\?|$)/.test(request.url())) requests.push(request.url()); });
    await page.goto(`${disabled.resolvedUrls!.local[0]}?example=sculta-plate`);
    const marker = page.locator('pre > code.language-sculta');
    await expect(marker).toBeHidden();
    await page.getByRole('radio', { name: 'Show', exact: true }).check();
    await expect(marker).toBeVisible();
    await expect(page.locator('.sculta-plate')).toHaveCount(0);
    expect(requests).toEqual([]);
  } finally {
    await disabled.close();
  }
});
