import { gotoRendererFixture, expect, test } from './renderer-test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';
import { readFile } from 'node:fs/promises';

let server: ViteDevServer;
test.beforeAll(async () => { server = await createPlaygroundServer(); await server.listen(); });
test.afterAll(async () => { await server?.close(); });

for (const style of ['', 'chalkboard']) {
  test(`visuals render, update and fit at 320px${style ? ` (${style})` : ''}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await gotoRendererFixture(page, server.resolvedUrls!.local[0]!);
    const source = await readFile(new URL('../examples/visuals.md', import.meta.url), 'utf8');
    const paths = {
      remark: '/@fs' + new URL('../packages/remark/src/index.ts', import.meta.url).pathname,
      runtime: '/@fs' + new URL('../packages/runtime/src/index.ts', import.meta.url).pathname,
    };
    await page.evaluate(async ({ paths, source, style }) => {
      const { renderActive } = await import(paths.remark) as typeof import('../packages/remark/src/index.js');
      const { mount } = await import(paths.runtime) as typeof import('../packages/runtime/src/index.js');
      const root = document.createElement('div');
      root.id = 'visuals';
      root.className = 'active-doc-host';
      if (style) root.dataset.activeStyle = style;
      root.innerHTML = renderActive(source, { locale: 'en-US' }).html;
      document.body.replaceChildren(root);
      mount(root, { locale: 'en-US' });
    }, { paths, source, style });
    const root = page.locator('#visuals');

    const marks = root.getByRole('list', { name: 'Number line: Fractions between 0 and 1' });
    await expect(marks.locator('.active-chart-share')).toHaveText(['0.400', '0.375', '0.375 to 0.400']);
    const line = root.locator('.active-numberline-svg');
    await expect(line).toBeVisible();
    const box = await line.boundingBox();
    expect(box!.width).toBeGreaterThan(200);
    expect(box!.width).toBeLessThanOrEqual(320);

    const meter = root.getByRole('meter', { name: 'Closeness' });
    await expect(meter).toHaveAttribute('value', '0.975');
    await expect(root.locator('.active-meter:has(meter[aria-label="Closeness"]) .active-meter-value')).toHaveText(/^9[78]%$/);
    await expect(root.locator('output[data-active-value="off"].active-tone-good')).toHaveText('0.025');

    await expect(root.locator('.active-grid-on')).toHaveCount(30);
    await expect(root.locator('.active-grid-text')).toHaveText('30 of 100');
    await root.getByRole('spinbutton', { name: 'Chance of rain' }).fill('45');
    await expect(root.locator('.active-grid-on')).toHaveCount(45);

    await expect(root.locator('.active-shape-text').first()).toHaveText('ground = 4.00, wall = 3.00, ladder = 5.00, angle 90.00°');
    const angle = root.locator('output[data-active-value="ladderAngle"]');
    await expect(angle).toHaveText('36.9');
    await expect(angle).toHaveClass(/active-tone-bad/);
    await expect(root.getByRole('meter', { name: 'Ladder angle in degrees' })).toBeVisible();
    await expect(root.getByText('Too shallow')).toBeVisible();
    await root.getByRole('spinbutton', { name: 'Ground distance' }).fill('8');
    await root.getByRole('spinbutton', { name: 'Wall height' }).fill('6');
    await expect(root.locator('.active-shape-text').first()).toHaveText('ground = 8.00, wall = 6.00, ladder = 10.00, angle 90.00°');
    await root.getByRole('spinbutton', { name: 'Ground distance' }).fill('1.5');
    await expect(angle).toHaveText('76.0');
    await expect(angle).toHaveClass(/active-tone-good/);
    await expect(root.getByText('A safe angle')).toBeVisible();
    await expect(root.getByText('Too shallow')).toBeHidden();
    await root.getByRole('spinbutton', { name: 'Ground distance' }).fill('8');
    await expect(root.locator('.active-shape-svg')).toHaveCount(3);

    // Moving the guess far off turns the tone bad and moves the point.
    const before = await root.locator('.active-numberline-point').first().getAttribute('cx');
    await root.getByRole('slider', { name: 'Guess' }).fill('0.9');
    await expect(root.locator('output[data-active-value="off"].active-tone-bad')).toHaveText('0.525');
    expect(await root.locator('.active-numberline-point').first().getAttribute('cx')).not.toBe(before);

    // Nothing overflows the narrow page.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
}
