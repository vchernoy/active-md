import { expect, test } from '@playwright/test';
import { encodeDocument } from '../apps/playground/src/share';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, preview, type PreviewServer } from 'vite';

let server: PreviewServer;
let directory: string;
let address: string;
test.beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'active-demo-'));
  const root = new URL('../apps/playground', import.meta.url).pathname;
  const config = { root, configFile: join(root, 'vite.config.ts'), base: '/active-md/', build: { outDir: directory, emptyOutDir: true } };
  await build(config);
  server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } });
  const port = server.httpServer.address();
  if (!port || typeof port === 'string') throw new Error('No preview port');
  address = `http://127.0.0.1:${port.port}/active-md/`;
});
test.afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
  await rm(directory, { recursive: true, force: true });
});

for (const route of ['demo/', '?example=api-rate-limit']) {
for (const saved of [false, true]) {
  test(`demo is directly bookmarkable, reactive and draft-safe (saved draft: ${saved}, route: ${route})`, async ({ page }) => {
    if (saved) await page.addInitScript(() => {
      if (localStorage.getItem('active-md.playground.source.v1') === null) localStorage.setItem('active-md.playground.source.v1', 'My existing draft');
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(address + route);
    await expect(page.locator('#mode-view')).toHaveAttribute('aria-pressed', 'true');
    const minutes = page.locator('[data-active-value="minutes"]');
    await expect(minutes).toHaveText('33.3');
    const slider = page.getByRole('slider', { name: 'Concurrent requests' });
    await slider.focus(); await page.keyboard.press('ArrowRight');
    await expect(minutes).toHaveText('16.7');
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
    await expect(minutes).toHaveText('8.3');
    await expect(page.locator('[data-active-when="parallelThroughput == rateLimit"]')).toBeVisible();
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
    await expect(minutes).toHaveText('8.3');
    await expect(page.locator('[data-active-when="parallelThroughput > rateLimit"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.locator('#mode-edit').click();
    const editor = page.locator('#source');
    await editor.fill((await editor.inputValue()).replace('minutes = seconds / 60', 'minutes = seconds / 30'));
    await page.locator('#mode-view').click();
    await expect(minutes).toHaveText('66.7');
    expect(await page.evaluate(() => localStorage.getItem('active-md.playground.source.v1'))).toBe(saved ? 'My existing draft' : null);
    await page.reload(); await expect(minutes).toHaveText('33.3');
    await page.goto(address);
    if (saved) await expect(editor).toHaveValue('My existing draft');
    else await expect(page.getByRole('heading', { level: 1 })).toHaveText('Documents you can interact with');
  });
}

}

test('a damaged demo share warns instead of silently presenting the canonical example', async ({ page }) => {
  await page.goto(address + 'demo/#doc=1.bad!');
  await expect(page.locator('[data-active-value="minutes"]')).toHaveText('33.3');
  await expect(page.locator('#status')).toContainText('That share link is damaged; showing the demo example instead.');
  await expect(page.locator('#status')).toContainText('Your regular Playground draft is kept.');
});


test('unknown example IDs keep ordinary draft reopening and do not load arbitrary paths', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('active-md.playground.source.v1', 'Ordinary saved draft'));
  const requests: string[] = [];
  page.on('request', request => requests.push(request.url()));
  for (const id of ['unknown', '../private.md', 'constructor']) {
    await page.goto(address + '?example=' + encodeURIComponent(id));
    await expect(page.locator('#source')).toHaveValue('Ordinary saved draft');
    await expect(page.locator('#mode-edit')).toHaveAttribute('aria-pressed', 'true');
  }
  expect(requests.some(url => url.includes('/private.md'))).toBe(false);
});

test('a self-contained share fragment takes precedence over the named example', async ({ page }) => {
  const hash = await encodeDocument('# Shared document\n\nExact shared content');
  await page.goto(address + '?example=api-rate-limit' + hash);
  await expect(page.locator('#doc')).toContainText('Exact shared content');
  await expect(page.locator('#doc')).not.toContainText('How long will it take to fetch');
  await page.locator('#mode-edit').click();
  await expect(page.locator('#source')).toHaveValue('# Shared document\n\nExact shared content');
});


test('queue recovery updates equations and hides drain time when capacity cannot catch up', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('active-md.playground.source.v1', 'Kept queue-demo draft'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(address + '?example=queue-recovery');
  const positive = page.locator('[data-active-when="spare > 0"]');
  const drain = page.locator('[data-active-when="spare > 0 and minutes >= 1"]');
  const flat = page.locator('[data-active-when="spare == 0"]');
  const growing = page.locator('[data-active-when="spare < 0"]');
  await expect(page.locator('[data-active-value="backlog"]')).toHaveText('60,000');
  await expect(drain.locator('[data-active-value="minutes"]')).toHaveText('20.0');
  await expect(positive.locator('math')).toContainText('1,200.00');
  await expect(flat).toBeHidden(); await expect(growing).toBeHidden();
  const capacity = page.getByRole('slider', { name: 'Processing capacity', exact: true });
  await capacity.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await expect(drain.locator('[data-active-value="minutes"]')).toHaveText('100.0');
  await expect(positive.locator('math')).toContainText('6,000.00');
  await page.keyboard.press('ArrowLeft');
  await expect(positive).toBeHidden(); await expect(drain).toBeHidden(); await expect(flat).toBeVisible(); await expect(growing).toBeHidden();
  await page.keyboard.press('ArrowLeft');
  await expect(positive).toBeHidden(); await expect(flat).toBeHidden(); await expect(growing).toBeVisible();
  await expect(growing.locator('output')).toHaveText('10');
  // Short drains read in seconds; from one minute on, in minutes (#207). Formulas are unchanged.
  const seconds = page.locator('[data-active-when="spare > 0 and minutes < 1"]');
  await page.getByRole('slider', { name: 'Outage duration in minutes', exact: true }).fill('1');
  await capacity.fill('200');
  const arrivals = page.getByRole('slider', { name: 'Incoming messages per second', exact: true });
  await arrivals.fill('99');
  await expect(seconds).toBeVisible();
  await expect(seconds).toContainText('58.81 seconds');
  await expect(drain).toBeHidden();
  await arrivals.fill('100');
  await expect(drain).toBeVisible();
  await expect(drain).toContainText('1.0 minutes');
  await expect(seconds).toBeHidden();
  await expect(page.locator('.active-error, .katex-error')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => localStorage.getItem('active-md.playground.source.v1'))).toBe('Kept queue-demo draft');
  await page.locator('#mode-edit').click();
  expect(await page.locator('#source').inputValue()).toContain('minutes = backlog / max(spare, 1) / 60');
});
