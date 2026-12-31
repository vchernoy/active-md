import { gotoRendererFixture, expect, test, type Locator, type Page } from './renderer-test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';

/** Generated line charts (#365, part 2) in the Playground. */

let server: ViteDevServer;
test.beforeAll(async () => { server = await createPlaygroundServer(); await server.listen(); });
test.afterAll(async () => { await server?.close(); });

const noPageScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const open = async (page: Page, id: string, style = '') => {
  await page.goto(server.resolvedUrls!.local[0]! + '?example=' + id);
  await expect(page.locator('#doc h1')).toBeVisible();
  if (style) await page.locator('#doc-style').selectOption(style);
  return page.locator('#doc');
};

/**
 * The page coordinates of a chart's drawing, from the SVG attributes scaled to the <svg> box (viewBox 0 0 1 1,
 * stretched), not from the boxes of the shapes, which include strokes in Firefox.
 */
const geometry = (fig: Locator) => fig.evaluate(el => {
  const svg = el.querySelector('svg.active-line-svg')!;
  const box = svg.getBoundingClientRect();
  const point = (x: number, y: number) => ({ x: box.left + x * box.width, y: box.top + y * box.height });
  const paths = [...svg.querySelectorAll('path')].map(p => ({
    cls: p.getAttribute('class')!,
    points: p.getAttribute('d')!.split(/[ML]/).filter(Boolean).map(s => { const [x, y] = s.split(' ').map(Number); return point(x!, y!); }),
    stroke: getComputedStyle(p).stroke, width: parseFloat(getComputedStyle(p).strokeWidth),
  }));
  const grid = [...svg.querySelectorAll('line')].map(l => point(0, Number(l.getAttribute('y1'))).y);
  const center = (s: Element) => { const r = s.getBoundingClientRect(); return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, left: r.left, right: r.right }; };
  return {
    box: { left: box.left, right: box.right, top: box.top, bottom: box.bottom },
    paths, grid,
    yLabels: [...el.querySelectorAll('.active-line-y > span')].map(center),
    xLabels: [...el.querySelectorAll('.active-line-x > span > span')].map(s => ({ ...center(s), text: s.textContent })),
    figure: { left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right },
  };
});

for (const style of ['', 'chalkboard']) {
  test(`fees over time: lines, axes and the data table follow the inputs at 375px${style ? ` (${style})` : ''}`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    const doc = await open(page, 'fees-over-time', style);
    const fig = doc.locator('figure.active-line');
    await expect(fig.locator('figcaption')).toHaveText('Balance with and without fees, in dollars');
    // The data table is there for assistive technology even while it is not shown.
    const table = doc.getByRole('table', { name: 'Balance with and without fees, in dollars' });
    await expect(table.getByRole('columnheader')).toHaveText(['Year', 'Without fees', 'With fees', 'Paid in']);
    await expect(table.getByRole('rowheader')).toHaveCount(31);
    await expect(table.getByRole('row').last()).toHaveText('30342,044282,399118,000');
    await expect(fig.locator('.active-line-plot')).toHaveAttribute('aria-hidden', 'true');

    let g = await geometry(fig);
    expect(g.paths.map(p => p.cls)).toEqual(['active-line-path active-chart-c3', 'active-line-path active-chart-c1', 'active-line-path active-chart-c8']);
    expect(g.paths.every(p => p.points.length === 31 && p.stroke !== 'none' && p.width >= 2)).toBe(true);
    // All three start at the same balance; at the end, without fees > with fees > paid in (higher is smaller y).
    expect(Math.abs(g.paths[0]!.points[0]!.y - g.paths[2]!.points[0]!.y)).toBeLessThan(0.5);
    const [gross, net, paid] = g.paths.map(p => p.points.at(-1)!.y);
    expect(gross!).toBeLessThan(net! - 10);
    expect(net!).toBeLessThan(paid! - 10);
    // Each value label is centred on its gridline (top label: the top line, 400,000), and the end label 342,044 sits
    // at 342,044 / 400,000 of the height.
    expect(g.yLabels).toHaveLength(5);
    g.yLabels.forEach((label, i) => expect(Math.abs(label.y - g.grid[g.grid.length - 1 - i]!)).toBeLessThan(2));
    expect((g.box.bottom - gross!) / (g.box.bottom - g.box.top)).toBeCloseTo(342044 / 400000, 2);
    // The x labels are under their points, inside the figure and apart from each other.
    expect(g.xLabels.map(l => l.text)).toEqual(['0', '6', '12', '18', '24', '30']);
    expect(Math.abs(g.xLabels[0]!.x - g.paths[1]!.points[0]!.x)).toBeLessThan(1);
    expect(Math.abs(g.xLabels.at(-1)!.x - g.paths[1]!.points.at(-1)!.x)).toBeLessThan(1);
    for (let i = 1; i < g.xLabels.length; i++) expect(g.xLabels[i]!.left).toBeGreaterThan(g.xLabels[i - 1]!.right + 4);
    expect(g.xLabels.at(-1)!.right).toBeLessThanOrEqual(g.figure.right);
    expect(await noPageScroll(page)).toBe(true);

    // No fees: the line without fees would be the same line, so it is hidden from the chart, the legend and the table.
    await doc.getByRole('slider', { name: 'Fees, % a year' }).fill('0');
    await expect(fig.locator('svg path')).toHaveCount(2);
    await expect(fig.locator('.active-line-key li').first()).toBeHidden();
    await expect(table.getByRole('columnheader')).toHaveText(['Year', 'With fees', 'Paid in']);
    // 50 years: 51 rows, still six x labels apart from each other on the phone.
    await doc.getByRole('slider', { name: 'Years' }).fill('50');
    await expect(table.getByRole('rowheader')).toHaveCount(51);
    g = await geometry(fig);
    expect(g.paths[0]!.points).toHaveLength(51);
    expect(g.xLabels.map(l => l.text)).toEqual(['0', '10', '20', '30', '40', '50']);
    for (let i = 1; i < g.xLabels.length; i++) expect(g.xLabels[i]!.left).toBeGreaterThan(g.xLabels[i - 1]!.right + 4);
    expect(await noPageScroll(page)).toBe(true);
  });
}

test('Show data shows the same table on screen, inside the chart, without page scroll', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  const doc = await open(page, 'fees-over-time');
  const fig = doc.locator('figure.active-line');
  const data = fig.locator('.active-line-data');
  const width = () => data.evaluate(el => el.getBoundingClientRect().width);
  expect(await width()).toBeLessThanOrEqual(1);
  await fig.getByText('Show data').click();
  expect(await width()).toBeGreaterThan(200);
  await expect(fig.getByRole('cell', { name: '282,399' })).toBeVisible();
  expect(await noPageScroll(page)).toBe(true);
  // While the open table overflows its box, the keyboard can reach it to scroll (Safari needs a tab stop), and
  // it is named after the chart (#382 review). Closed, the 1px box is never a tab stop.
  await expect(data).not.toHaveAttribute('tabindex');
  await data.evaluate(el => { el.style.maxWidth = '120px'; });
  await expect(data).toHaveAttribute('tabindex', '0');
  await expect(data).toHaveAttribute('aria-label', /^Scrollable data: Balance with and without fees/);
  await fig.getByText('Show data').click();
  expect(await width()).toBeLessThanOrEqual(1);
  await expect(data).not.toHaveAttribute('tabindex');
  await expect(data).not.toHaveAttribute('aria-label');
});

test('the lines stay visible in dark mode and with forced colors', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 900, height: 900 });
  const doc = await open(page, 'savings-years');
  const fig = doc.locator('figure.active-line');
  const strokes = () => fig.evaluate(el => {
    const bg = getComputedStyle(document.body).backgroundColor;
    return { bg, paths: [...el.querySelectorAll('path')].map(p => getComputedStyle(p).stroke), grid: getComputedStyle(el.querySelector('line')!).stroke };
  });
  let s = await strokes();
  expect(s.paths).toHaveLength(2);
  expect(new Set(s.paths).size).toBe(2);
  expect(s.paths.every(c => c !== 'none' && c !== s.bg && c !== 'rgba(0, 0, 0, 0)')).toBe(true);
  await page.emulateMedia({ colorScheme: 'dark', forcedColors: 'active' });
  s = await strokes();
  expect(new Set(s.paths).size).toBe(2);
  expect(s.paths.every(c => c !== 'none' && c !== 'rgba(0, 0, 0, 0)')).toBe(true);
  expect(s.grid).not.toBe('none');
});

test('the runtime rebuilds a line chart to the HTML the server renders', async ({ page }) => {
  await gotoRendererFixture(page, server.resolvedUrls!.local[0]!);
  const source = (n: number) => `\`\`\`calc\ninput n = ${n} in 0..30\ninput on = 1 in 0..1\nfn step(r) r with { i: r.i + 1, v: r.v * 1.5 - 3 }\nr0 = { i: 0, v: 1 }\n\`\`\`\n\n:edit[N]{input=n}\n\n:::line[L]{from=r0 next="step(row)" until="row.i >= n" limit=31 every=4 x="row.i * 10" xlabel=X}\n::series[V]{value=row.v show=on}\n::series[W]{value="10 / (row.i - 5)" color=6}\n:::\n`;
  const paths = {
    remark: '/@fs' + new URL('../packages/remark/src/index.ts', import.meta.url).pathname,
    runtime: '/@fs' + new URL('../packages/runtime/src/index.ts', import.meta.url).pathname,
  };
  const same = await page.evaluate(async ({ paths, a, b }) => {
    const { renderActive } = await import(paths.remark) as typeof import('../packages/remark/src/index.js');
    const { mount } = await import(paths.runtime) as typeof import('../packages/runtime/src/index.js');
    const root = document.createElement('div');
    root.innerHTML = renderActive(a, { locale: 'en-US' }).html;
    document.body.replaceChildren(root);
    const mounted = mount(root, { locale: 'en-US' });
    mounted.session.set('n', 21);
    const fresh = document.createElement('div');
    fresh.innerHTML = renderActive(b, { locale: 'en-US' }).html;
    const parts = (el: Element) => [...el.querySelectorAll('figure.active-line')].map(x => x.outerHTML.replace(/ xmlns="[^"]*"/g, ''));
    return { live: parts(root), fresh: parts(fresh), rows: root.querySelectorAll('tbody tr').length };
  }, { paths, a: source(4), b: source(21) });
  expect(same.rows).toBe(7);
  expect(same.live).toEqual(same.fresh);
});
