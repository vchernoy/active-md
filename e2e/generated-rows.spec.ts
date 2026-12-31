import { gotoRendererFixture, expect, test, type Locator, type Page } from './renderer-test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';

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

/** Each column's filled extent: the viewBox attributes scaled to the <svg> box (Firefox's boxes of SVG shapes include strokes). */
const columns = (items: Locator) => items.evaluateAll(lis => lis.map(li => {
  const rects = [...li.querySelectorAll('rect')].map(r => {
    const box = r.ownerSVGElement!.getBoundingClientRect();
    const top = box.top + Number(r.getAttribute('y')) * box.height;
    return { top, bottom: top + Number(r.getAttribute('height')) * box.height };
  });
  return { top: Math.min(...rects.map(r => r.top)), bottom: Math.max(...rects.map(r => r.bottom)) };
}));

for (const style of ['', 'chalkboard']) {
  test(`savings: the generated table and columns grow and shrink with the years, inside their boxes at 375px${style ? ` (${style})` : ''}`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    const doc = await open(page, 'savings-years', style);
    const table = doc.getByRole('table', { name: 'Year by year, in dollars' });
    await expect(table.getByRole('columnheader')).toHaveText(['Year', 'Balance', 'Paid in', 'Growth so far']);
    await expect(table.getByRole('rowheader')).toHaveText(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    await expect(table.getByRole('row', { name: /^10 / })).toHaveText('1031,38222,0009,382');
    const chart = doc.getByRole('list', { name: 'Bar chart: Balance every other year, in dollars' });
    const items = chart.getByRole('listitem');
    await expect(items).toHaveCount(6);
    await expect(items.last()).toHaveText('Year 10: Paid in 22,000, Growth 9,382; total 31,382');
    // One baseline; heights follow the totals.
    const boxes = await columns(items);
    // One baseline within a pixel: rounding to whole pixels splits values that sit on a .5 boundary (Firefox).
    expect(Math.max(...boxes.map(b => b.bottom)) - Math.min(...boxes.map(b => b.bottom))).toBeLessThan(1);
    expect((boxes[5]!.bottom - boxes[5]!.top) / (boxes[0]!.bottom - boxes[0]!.top)).toBeCloseTo(31382 / 10000, 1);
    // The table scrolls inside its own focusable box, not the page.
    const scroller = doc.getByRole('region', { name: 'Year by year, in dollars' });
    await expect(scroller).toHaveAttribute('tabindex', '0');
    const numbers = await table.locator('tbody td').first().evaluate(td => getComputedStyle(td).textAlign);
    expect(['end', 'right']).toContain(numbers);

    const years = doc.getByRole('slider', { name: 'Years' });
    await years.fill('40');
    await expect(table.locator('tbody tr')).toHaveCount(41);
    await expect(items).toHaveCount(21);
    await expect(items.last()).toContainText('Year 40');
    // 21 columns: wider than the phone, so the chart scrolls inside itself.
    const list = chart;
    expect(await list.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    expect(await noPageScroll(page)).toBe(true);
    await years.fill('3');
    await expect(table.locator('tbody tr')).toHaveCount(4);
    await expect(items).toHaveText([/^Year 0:/, /^Year 2:/, /^Year 3:/]);
    expect(await noPageScroll(page)).toBe(true);
  });
}

test('loan schedule: an extra payment removes rows, in the table and the chart', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  const doc = await open(page, 'loan-schedule');
  const table = doc.getByRole('table', { name: 'Year by year, in dollars' });
  const rows = table.locator('tbody tr');
  const bars = doc.getByRole('list', { name: "Bar chart: What each year's payments went to, in dollars" }).getByRole('listitem');
  await expect(rows).toHaveCount(25);
  await expect(bars).toHaveCount(25);
  await expect(rows.last()).toHaveText(/^25.*0$/);
  const extra = doc.getByRole('textbox', { name: 'Extra each month' }).or(doc.getByRole('spinbutton', { name: 'Extra each month' }));
  await extra.fill('1000'); await extra.press('Enter');
  // 132 payments: 11 years.
  await expect(rows).toHaveCount(11);
  await expect(bars).toHaveCount(11);
  await expect(doc.locator('output[data-active-value="payments"]').first()).toHaveText('132');
  // The last year pays only what is left (its last payment is about half): a shorter bar than the full years before it.
  const lengths = await bars.evaluateAll(lis => lis.map(li => [...li.querySelectorAll('rect')].reduce((sum, r) => sum + Number(r.getAttribute('width')) * r.ownerSVGElement!.getBoundingClientRect().width, 0)));
  expect(lengths[10]!).toBeLessThan(lengths[0]! - 5);
  expect(Math.abs(lengths[9]! - lengths[0]!)).toBeLessThan(1);
  await expect(table.locator('.active-error')).toHaveCount(0);
  await extra.fill('0'); await extra.press('Enter');
  await expect(rows).toHaveCount(25);
});

test('the runtime rebuilds generated rows to the HTML the server renders', async ({ page }) => {
  await gotoRendererFixture(page, server.resolvedUrls!.local[0]!);
  const source = (n: number) => `\`\`\`calc\ninput n = ${n} in 0..20\nfn step(r) r with { i: r.i + 1, v: r.v * 2 }\nr0 = { i: 0, v: 1 }\n\`\`\`\n\n:edit[N]{input=n}\n\n:::table[T]{from=r0 next="step(row)" until="row.i >= n" limit=21 every=3}\n::col[I]{value=row.i}\n::col[V]{value=row.v format=int}\n:::\n\n:::bars[B]{direction=up from=r0 next="step(row)" until="row.i >= n" limit=21 every=2}\n::bar[I{{row.i}}]{value=row.v}\n:::\n`;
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
    mounted.session.set('n', 11);
    const fresh = document.createElement('div');
    fresh.innerHTML = renderActive(b, { locale: 'en-US' }).html;
    const parts = (el: Element) => [...el.querySelectorAll('.active-table, figure.active-bars')].map(x => x.outerHTML.replace(/ xmlns="[^"]*"/g, ''));
    return { live: parts(root), fresh: parts(fresh), rows: root.querySelectorAll('tbody tr').length };
  }, { paths, a: source(4), b: source(11) });
  expect(same.rows).toBe(5);
  expect(same.live).toEqual(same.fresh);
});

test('the runtime rebuilds rows= charts to the HTML the server renders, as the array grows and empties', async ({ page }) => {
  await gotoRendererFixture(page, server.resolvedUrls!.local[0]!);
  const source = (n: number) => `\`\`\`calc\ninput n = ${n} in 0..20\nfn step(r) r with { i: r.i + 1, v: r.v * 2 }\nr0 = { i: 0, v: 1 }\npath = scan r = r0 for k in range(1, n) do step(r)\n\`\`\`\n\n:edit[N]{input=n}\n\n:::bars[B]{direction=up rows=path limit=20 every=2 labels=none format=int}\n::bar[I{{row.i}}]\n::segment[V]{value=row.v}\n::segment[One]{value=1}\n:::\n\n:::line[L]{from=r0 rows=path limit=21 x=row.i xformat=plain format=int}\n::series[V]{value=row.v}\n:::\n`;
  const paths = {
    remark: '/@fs' + new URL('../packages/remark/src/index.ts', import.meta.url).pathname,
    runtime: '/@fs' + new URL('../packages/runtime/src/index.ts', import.meta.url).pathname,
  };
  const result = await page.evaluate(async ({ paths, sources }) => {
    const { renderActive } = await import(paths.remark) as typeof import('../packages/remark/src/index.js');
    const { mount } = await import(paths.runtime) as typeof import('../packages/runtime/src/index.js');
    const root = document.createElement('div');
    root.innerHTML = renderActive(sources[0]!.md, { locale: 'en-US' }).html;
    document.body.replaceChildren(root);
    const mounted = mount(root, { locale: 'en-US' });
    const parts = (el: Element) => [...el.querySelectorAll('figure.active-chart')].map(x => x.outerHTML.replace(/ xmlns="[^"]*"/g, ''));
    return sources.slice(1).map(({ n, md }) => {
      mounted.session.set('n', n);
      const fresh = document.createElement('div');
      fresh.innerHTML = renderActive(md, { locale: 'en-US' }).html;
      return { n, live: parts(root), fresh: parts(fresh), bars: root.querySelectorAll('.active-bars-list > li').length, line: root.querySelectorAll('.active-line-data tbody tr').length };
    });
  }, { paths, sources: [4, 11, 0, 20, 3].map(n => ({ n, md: source(n) })) });
  expect(result.map(r => [r.n, r.bars, r.line])).toEqual([[11, 6, 12], [0, 0, 1], [20, 11, 21], [3, 2, 4]]);
  for (const r of result) expect(r.live, `n=${r.n}`).toEqual(r.fresh);
});
