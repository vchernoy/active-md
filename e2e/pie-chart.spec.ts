import { gotoRendererFixture, expect, test } from './renderer-test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';
import { readFile } from 'node:fs/promises';

let server: ViteDevServer;
test.beforeAll(async () => { server = await createPlaygroundServer(); await server.listen(); });
test.afterAll(async () => { await server?.close(); });

for (const style of ['', 'chalkboard']) {
  test(`pie charts draw, update and fit at 320px${style ? ` (${style})` : ''}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await gotoRendererFixture(page, server.resolvedUrls!.local[0]!);
    const source = await readFile(new URL('../examples/portfolio-pie.md', import.meta.url), 'utf8');
    const paths = {
      remark: '/@fs' + new URL('../packages/remark/src/index.ts', import.meta.url).pathname,
      runtime: '/@fs' + new URL('../packages/runtime/src/index.ts', import.meta.url).pathname,
    };
    await page.evaluate(async ({ paths, source, style }) => {
      const { renderActive } = await import(paths.remark) as typeof import('../packages/remark/src/index.js');
      const { mount } = await import(paths.runtime) as typeof import('../packages/runtime/src/index.js');
      const root = document.createElement('div');
      root.id = 'pies';
      if (style) root.dataset.activeStyle = style;
      root.innerHTML = renderActive(source, { locale: 'en-US' }).html;
      document.body.replaceChildren(root);
      mount(root, { locale: 'en-US' });
    }, { paths, source, style });
    const first = page.locator('#pies figure').first();
    await expect(first.locator('figcaption')).toHaveText('Portfolio by share');
    await expect(first.getByRole('img', { name: 'Pie chart: Portfolio by share' })).toBeVisible();
    await expect(first.getByRole('listitem')).toHaveCount(3);
    await expect(first.locator('.active-chart-share')).toHaveText(['60%', '30%', '10%']);
    const box = await first.locator('svg').boundingBox();
    expect(box!.width).toBeGreaterThan(100);
    expect(Math.abs(box!.width - box!.height)).toBeLessThan(1);
    const fill = await first.locator('svg path').first().evaluate(el => getComputedStyle(el).fill);
    expect(fill).not.toBe('rgb(0, 0, 0)');
    await page.getByRole('spinbutton', { name: 'Bonds' }).fill('6000');
    await expect(first.locator('.active-chart-share')).toHaveText(['40%', '20%', '40%']);
    await expect(page.locator('#pies figure').nth(1).locator('.active-chart-share').first()).toHaveText('6,000 (40.0%)');
    await expect(page.locator('#pies figure').nth(2).locator('.active-chart-share')).toHaveText(['60%', '40%']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
