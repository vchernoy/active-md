import { gotoRendererFixture, expect, test, type Page } from './renderer-test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';
import { readFile } from 'node:fs/promises';

let server: ViteDevServer;
test.beforeAll(async () => { server = await createPlaygroundServer(); await server.listen(); });
test.afterAll(async () => { await server?.close(); });

async function show(page: Page, style = '') {
  await gotoRendererFixture(page, server.resolvedUrls!.local[0]!);
  const source = await readFile(new URL('../examples/loan-flow.md', import.meta.url), 'utf8');
  const paths = {
    remark: '/@fs' + new URL('../packages/remark/src/index.ts', import.meta.url).pathname,
    runtime: '/@fs' + new URL('../packages/runtime/src/index.ts', import.meta.url).pathname,
  };
  await page.evaluate(async ({ paths, source, style }) => {
    const { renderActive } = await import(paths.remark) as typeof import('../packages/remark/src/index.js');
    const { mount } = await import(paths.runtime) as typeof import('../packages/runtime/src/index.js');
    const root = document.createElement('div');
    root.id = 'flow';
    if (style) root.dataset.activeStyle = style;
    root.innerHTML = renderActive(source, { locale: 'en-US' }).html;
    document.body.replaceChildren(root);
    mount(root, { locale: 'en-US' });
  }, { paths, source, style });
  return page.locator('#flow figure').first();
}

const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;

for (const style of ['', 'chalkboard']) {
  test(`a flow lays nodes on the grid, draws edges and follows the inputs${style ? ` (${style})` : ''}`, async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 900 });
    const fig = await show(page, style);
    await expect(fig.locator('figcaption')).toHaveText('Loan decision');
    await expect(fig.getByRole('img', { name: 'Flowchart: Loan decision' })).toBeVisible();
    await expect(fig.locator('.active-flow-node')).toHaveCount(5);
    // Layers go down: Apply above the check, the check above the income check, the outcomes side by side at the bottom.
    const apply = await box(page, '#flow figure .active-flow-r1');
    const check = await box(page, '#flow figure .active-flow-r2');
    const [yes, no] = [await fig.locator('.active-flow-r4').nth(0).boundingBox(), await fig.locator('.active-flow-r4').nth(1).boundingBox()];
    expect(check.y).toBeGreaterThan(apply.y + apply.height);
    expect(yes!.y).toBeCloseTo(no!.y, 0);
    expect(no!.x).toBeGreaterThan(yes!.x + yes!.width);
    // The SVG covers the grid at a uniform scale: 1 unit is 1em.
    const svg = fig.locator('svg.active-flow-svg');
    await expect(svg).toHaveAttribute('aria-hidden', 'true');
    const scale = await svg.evaluate(el => {
      const r = el.getBoundingClientRect();
      const vb = (el as SVGSVGElement).viewBox.baseVal;
      return [r.width / vb.width, r.height / vb.height, parseFloat(getComputedStyle(el).fontSize)];
    });
    expect(scale[0]).toBeCloseTo(scale[2]!, 1);
    expect(scale[1]).toBeCloseTo(scale[2]!, 1);
    // The first edge's arrow tip touches the top vertex of the check diamond.
    const head = await fig.locator('.active-flow-head').first().boundingBox();
    expect(Math.abs(head!.y + head!.height - check.y)).toBeLessThan(2);
    // Score 640: the "no" path to Rejected is highlighted.
    await expect(fig.locator('.active-flow-node.active-flow-on')).toHaveText(['Rejected']);
    await expect(fig.locator('.active-flow-edge.active-flow-on')).toHaveCount(1);
    const on = await fig.locator('.active-flow-edge.active-flow-on .active-flow-line').evaluate(el => getComputedStyle(el).stroke);
    const off = await fig.locator('.active-flow-edge:not(.active-flow-on) .active-flow-line').first().evaluate(el => getComputedStyle(el).stroke);
    expect(on).not.toBe(off);
    await page.getByRole('spinbutton', { name: 'Credit score' }).fill('750');
    await expect(fig.locator('.active-flow-node.active-flow-on .active-flow-text')).toHaveText(['Income 4,000 ≥ 3,000?', 'Approved']);
    await expect(fig.locator('.active-flow-r2 .active-value')).toHaveText('750');
    await expect(fig.locator('.active-flow-edge.active-flow-on')).toHaveCount(2);
    await expect(fig.locator('.active-flow-label.active-flow-on')).toHaveText(['yes', 'yes']);
    // The text alternative: one item per node, with its outgoing edges and the current path.
    const steps = fig.getByRole('list', { name: 'Flowchart steps: Loan decision' });
    // "(current)" is display: none on items off the path, so it is not read there (innerText skips it).
    expect(await steps.getByRole('listitem').nth(1).evaluate(el => (el as HTMLElement).innerText)).toBe('Credit score 750 > 700? → yes: Income 4,000 ≥ 3,000? (current); no: Rejected');
    // direction=right puts layers in columns, and the back edge is dashed.
    const right = page.locator('#flow figure').nth(1);
    const fill = await right.locator('.active-flow-r1').boundingBox();
    const done = await right.locator('.active-flow-r4').boundingBox();
    expect(done!.x).toBeGreaterThan(fill!.x + 3 * fill!.width);
    expect(done!.y).toBeCloseTo(fill!.y, 0);
    expect(await right.locator('.active-flow-back .active-flow-line').evaluate(el => getComputedStyle(el).strokeDasharray)).not.toBe('none');
  });
}

test('a flow scrolls inside itself at 320px, not the page', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const fig = await show(page);
  const scroll = fig.locator('.active-flow-scroll');
  const [client, width] = await scroll.evaluate(el => [el.clientWidth, el.scrollWidth]);
  expect(width).toBeGreaterThan(client);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // While it overflows it is a named tab stop, so the keyboard can scroll it in Safari too (#372).
  await expect(scroll).toHaveAttribute('tabindex', '0');
  await expect(fig.getByRole('group', { name: 'Scrollable flowchart' })).toBeVisible();
  await scroll.focus();
  expect(await scroll.evaluate(el => getComputedStyle(el).outlineStyle)).toBe('solid');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => scroll.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
});

test('a flow that fits adds no tab stop (#372)', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  const scroll = (await show(page)).locator('.active-flow-scroll');
  expect(await scroll.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(scroll).not.toHaveAttribute('tabindex');
  await expect(scroll).not.toHaveAttribute('role');
});

test('forced colors keep the highlighted path visible', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.setViewportSize({ width: 900, height: 900 });
  const fig = await show(page);
  const on = await fig.locator('.active-flow-edge.active-flow-on .active-flow-line').evaluate(el => getComputedStyle(el).stroke);
  const off = await fig.locator('.active-flow-edge:not(.active-flow-on) .active-flow-line').first().evaluate(el => getComputedStyle(el).stroke);
  expect(on).not.toBe(off);
  const node = await fig.locator('.active-flow-node.active-flow-on').evaluate(el => getComputedStyle(el).borderTopWidth);
  expect(parseFloat(node)).toBeGreaterThanOrEqual(3);
});

test('dark mode uses the dark chart palette for the highlight', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 900, height: 900 });
  const fig = await show(page);
  const on = await fig.locator('.active-flow-edge.active-flow-on .active-flow-line').evaluate(el => getComputedStyle(el).stroke);
  expect(on).toBe('rgb(79, 163, 224)');
});
