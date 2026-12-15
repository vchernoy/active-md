import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { build, preview, type PreviewServer } from 'vite';

const root = fileURLToPath(new URL('../apps/playground', import.meta.url));
const base = '/active-md/';
let temporary: string | undefined;
let server: PreviewServer | undefined;
let url: string;

test.describe.configure({ timeout: 90_000 });
test.beforeAll(async ({ browserName }) => {
  if (browserName !== 'chromium') return;
  temporary = await mkdtemp(join(tmpdir(), 'active-md-production-'));
  const outDir = join(temporary, 'dist');
  await build({ root, base, cacheDir: join(temporary, 'cache'), logLevel: 'error',
    define: { 'import.meta.env.VITE_SCULTA': JSON.stringify('on') },
    build: { outDir, emptyOutDir: true } });
  server = await preview({ root, base, build: { outDir },
    preview: { host: '127.0.0.1', port: 0 } });
  url = server.resolvedUrls!.local[0]!;
});
test.afterAll(async () => {
  try {
    if (server) await new Promise<void>((resolve, reject) => {
      server!.httpServer.close(error => error ? reject(error) : resolve());
    });
  } finally {
    if (temporary) await rm(temporary, { recursive: true, force: true });
  }
});

test('production Sculta assets load lazily under the Pages base and render with the shipped CSP', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The enabled model uses Chromium software WebGL.');
  const assets: string[] = [];
  const wasmStatuses: number[] = [];
  page.on('request', request => {
    if (/sculta-viewer|sculta-worker|\.wasm(?:\?|$)/.test(request.url())) assets.push(request.url());
  });
  page.on('response', response => {
    if (/\.wasm(?:\?|$)/.test(response.url())) wasmStatuses.push(response.status());
  });
  await page.goto(url);
  await expect(page.locator('#doc h1')).toBeVisible();
  expect(assets).toEqual([]);
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute('content', /connect-src 'self'/);

  await page.goto(`${url}?example=sculta-plate`);
  await expect(page.getByRole('heading', { name: 'Design a mounting plate' })).toBeVisible();
  expect(assets).toEqual([]);
  await page.getByRole('radio', { name: 'Show', exact: true }).check();
  const model = page.locator('.sculta-model');
  await expect(model).toHaveAttribute('data-sculta-rendered', '1', { timeout: 20_000 });
  await page.getByRole('slider', { name: 'Thickness (mm)' }).fill('16');
  await expect(model).toHaveAttribute('data-sculta-rendered', '2', { timeout: 20_000 });
  expect(assets.some(asset => asset.includes('sculta-worker-'))).toBe(true);
  expect(wasmStatuses).toEqual([200]);
  for (const asset of assets) {
    expect(new URL(asset).origin).toBe(new URL(url).origin);
    expect(new URL(asset).pathname).toMatch(/^\/active-md\/assets\//);
  }

  const license = model.getByRole('link', { name: 'GPL-3.0-or-later license' });
  await expect(license).toHaveAttribute('href', `${base}licenses/sculta-3d-0.4.7.txt`);
  const response = await page.request.get(new URL((await license.getAttribute('href'))!, url).href);
  expect(response.status()).toBe(200);
  expect(await response.text()).toContain('GNU GENERAL PUBLIC LICENSE');
});

test('a transient production WASM load failure can retry when the unchanged model is revealed', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The enabled model uses Chromium software WebGL.');
  let attempts = 0;
  await page.route(/\/assets\/.*\.wasm(?:\?|$)/, async route => {
    attempts++;
    if (attempts === 1) await route.fulfill({ status: 503, body: 'Temporarily unavailable' });
    else await route.continue();
  });
  await page.goto(`${url}?example=sculta-plate`);
  await page.getByRole('radio', { name: 'Show', exact: true }).check();
  const model = page.locator('.sculta-model');
  await expect(model.getByRole('status')).toHaveText('Sculta could not load.', { timeout: 20_000 });
  expect(attempts).toBe(1);
  await page.getByRole('radio', { name: 'Hide', exact: true }).check();
  await page.getByRole('radio', { name: 'Show', exact: true }).check();
  await expect(model).toHaveAttribute('data-sculta-rendered', '1', { timeout: 20_000 });
  expect(attempts).toBe(2);
});
