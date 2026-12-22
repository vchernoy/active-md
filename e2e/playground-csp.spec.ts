import { expect, test } from '@playwright/test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';
let server: ViteDevServer;
let url: string;
test.beforeAll(async () => {
  server = await createPlaygroundServer();
  await server.listen();
  url = server.resolvedUrls!.local[0]!;
});
test.afterAll(async () => { await server?.close(); });

// #321: the page's Content Security Policy lets only the playground's own scripts run, so a script a host injects
// (Cloudflare Web Analytics on vchernoy.xyz) is refused before any request leaves the browser.
test('the playground runs under its CSP and refuses injected third-party scripts', async ({ page }) => {
  const thirdParty: string[] = [];
  page.on('response', response => { if (!response.url().startsWith(url)) thirdParty.push(response.url()); });
  await page.addInitScript(() => {
    (window as unknown as { cspViolations: string[] }).cspViolations = [];
    document.addEventListener('securitypolicyviolation', event =>
      (window as unknown as { cspViolations: string[] }).cspViolations.push(`${event.effectiveDirective} ${event.blockedURI}`));
  });
  const violations = () => page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations);

  await page.goto(url + '?playground');
  await expect(page.locator('#source')).not.toHaveValue('');
  await page.locator('#mode-view').click();
  await expect(page.locator('#doc .katex').first()).toBeVisible();
  expect(await violations()).toEqual([]);

  await page.evaluate(() => {
    const script = document.createElement('script');
    script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    document.body.append(script);
  });
  await expect.poll(violations).toHaveLength(1);
  expect((await violations())[0]).toMatch(/^script-src(-elem)? https:\/\/static\.cloudflareinsights\.com/);
  expect(thirdParty).toEqual([]);
});
