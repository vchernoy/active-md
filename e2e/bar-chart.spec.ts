import { gotoRendererFixture, expect, test } from './renderer-test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';
import { readFile } from 'node:fs/promises';

let server: ViteDevServer;
test.beforeAll(async () => { server = await createPlaygroundServer(); await server.listen(); });
test.afterAll(async () => { await server?.close(); });

for (const style of ['', 'chalkboard']) {
  test(`bar charts draw on one scale, update and fit at 320px${style ? ` (${style})` : ''}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await gotoRendererFixture(page, server.resolvedUrls!.local[0]!);
    const source = await readFile(new URL('../examples/budget-bars.md', import.meta.url), 'utf8');
    const paths = {
      remark: '/@fs' + new URL('../packages/remark/src/index.ts', import.meta.url).pathname,
      runtime: '/@fs' + new URL('../packages/runtime/src/index.ts', import.meta.url).pathname,
    };
    await page.evaluate(async ({ paths, source, style }) => {
      const { renderActive } = await import(paths.remark) as typeof import('../packages/remark/src/index.js');
      const { mount } = await import(paths.runtime) as typeof import('../packages/runtime/src/index.js');
      const root = document.createElement('div');
      root.id = 'bars';
      if (style) root.dataset.activeStyle = style;
      root.innerHTML = renderActive(source, { locale: 'en-US' }).html;
      document.body.replaceChildren(root);
      mount(root, { locale: 'en-US' });
    }, { paths, source, style });
    const first = page.locator('#bars figure').first();
    await expect(first.locator('figcaption')).toHaveText('Monthly budget');
    const list = first.getByRole('list', { name: 'Bar chart: Monthly budget' });
    await expect(list.getByRole('listitem')).toHaveCount(4);
    await expect(first.locator('.active-chart-share')).toHaveText(['1,200', '600', '300', '900']);
    // Every track starts at the same x and has the same width, so the bars share one scale.
    const tracks = await first.locator('.active-bar-track').evaluateAll(els => els.map(el => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width)]; }));
    expect(new Set(tracks.map(t => t.join())).size).toBe(1);
    expect(tracks[0]![1]).toBeGreaterThan(60);
    const rent = await first.locator('rect').first().boundingBox();
    const fun = await first.locator('rect').nth(2).boundingBox();
    expect(rent!.width / fun!.width).toBeCloseTo(4, 1);
    const fill = await first.locator('rect').first().evaluate(el => getComputedStyle(el).fill);
    expect(fill).not.toBe('rgb(0, 0, 0)');
    await page.getByRole('spinbutton', { name: 'Rent' }).fill('2500');
    await expect(first.locator('.active-chart-share')).toHaveText(['2,500', '600', '300', '-400']);
    await expect(first.locator('line.active-bar-zero')).toHaveCount(4);
    await expect(page.locator('#bars figure').nth(1).locator('.active-chart-share')).toHaveText(['83%', '20%', '10%']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test('a long error on a bar wraps instead of widening the page at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await gotoRendererFixture(page, server.resolvedUrls!.local[0]!);
  const source = '```calc\ninput x = -8 in -10..10\n```\n\n:::bars[Powers]\n::bar[Cube root of a negative number]{value="x ^ (1/3)"}\n::bar[Square]{value="x ^ 2"}\n:::\n';
  const paths = {
    remark: '/@fs' + new URL('../packages/remark/src/index.ts', import.meta.url).pathname,
    runtime: '/@fs' + new URL('../packages/runtime/src/index.ts', import.meta.url).pathname,
  };
  await page.evaluate(async ({ paths, source }) => {
    const { renderActive } = await import(paths.remark) as typeof import('../packages/remark/src/index.js');
    const { mount } = await import(paths.runtime) as typeof import('../packages/runtime/src/index.js');
    const root = document.createElement('div');
    root.innerHTML = renderActive(source, { locale: 'en-US' }).html;
    document.body.replaceChildren(root);
    mount(root, { locale: 'en-US' });
  }, { paths, source });
  const error = page.locator('.active-chart-share.active-error');
  await expect(error).toHaveText(/^⚠ .{20,}/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const box = await error.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(320);
});
