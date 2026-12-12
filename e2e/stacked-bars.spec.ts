import { expect, test, type Page } from '@playwright/test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';

let server: ViteDevServer;
test.beforeAll(async () => { server = await createPlaygroundServer(); await server.listen(); });
test.afterAll(async () => { await server?.close(); });

const noPageScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const style of ['', 'chalkboard']) {
  test(`stacked columns: one scale, live show= and a text alternative per column at 375px${style ? ` (${style})` : ''}`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    await page.goto(server.resolvedUrls!.local[0]! + '?example=stacked-bars');
    await expect(page.locator('#doc h1')).toBeVisible();
    if (style) await page.locator('#doc-style').selectOption(style);
    const doc = page.locator('#doc');
    const columns = doc.getByRole('list', { name: 'Bar chart: Balance after 10, 20 and 30 years' });
    const items = columns.getByRole('listitem');
    await expect(items).toHaveText([
      '10 years: Contributed 36,000, Growth 10,309, Lost to fees 2,433; total 48,742',
      '20 years: Contributed 72,000, Growth 49,741, Lost to fees 14,290; total 136,032',
      '30 years: Contributed 108,000, Growth 136,613, Lost to fees 47,741; total 292,354',
    ]);
    // Only the totals are visible text; the parts are for screen readers.
    await expect(items.locator('.active-chart-share')).toHaveText(['48,742', '136,032', '292,354']);
    await expect(items.first().locator('.active-bar-parts')).toHaveCSS('position', 'absolute');
    // Every column stands on the same baseline and its height follows its total.
    const boxes = await items.evaluateAll(lis => lis.map(li => {
      // Fill geometry: the viewBox attributes scaled to the <svg> box. Firefox's getBoundingClientRect on SVG
      // shapes includes the (non-scaling) stroke, which skews heights by a few pixels (#366 CI).
      const rects = [...li.querySelectorAll('rect')].map(r => {
        const box = r.ownerSVGElement!.getBoundingClientRect();
        const top = box.top + Number(r.getAttribute('y')) * box.height;
        return { top, bottom: top + Number(r.getAttribute('height')) * box.height, width: Number(r.getAttribute('width')) * box.width };
      });
      return { bottom: Math.max(...rects.map(r => r.bottom)), top: Math.min(...rects.map(r => r.top)), width: rects[0]!.width, label: li.querySelector('.active-chart-label')!.getBoundingClientRect().top };
    }));
    // One baseline within a pixel: rounding to whole pixels splits values that sit on a .5 boundary (Firefox).
    expect(Math.max(...boxes.map(b => b.bottom)) - Math.min(...boxes.map(b => b.bottom))).toBeLessThan(1);
    expect(boxes.every(b => b.label > b.bottom && b.width > 20)).toBe(true);
    // The tallest column fills the track (11rem).
    expect(boxes[2]!.bottom - boxes[2]!.top).toBeGreaterThan(150);
    expect((boxes[2]!.bottom - boxes[2]!.top) / (boxes[0]!.bottom - boxes[0]!.top)).toBeCloseTo(292354 / 48742, 0);
    const fill = await items.first().locator('rect').first().evaluate(el => getComputedStyle(el).fill);
    expect(fill).not.toBe('rgb(0, 0, 0)');
    const key = doc.locator('.active-bars-key').first();
    await expect(key.getByText('Lost to fees')).toBeVisible();
    const percent = doc.getByRole('list', { name: 'Bar chart: What 30 years of saving is made of' });
    await expect(percent.getByRole('listitem')).toHaveCount(2);
    await expect(percent.getByText('Contributed 108,000 (37%)').first()).toBeVisible();
    // With labels=value the parts are visible text under the bar, beside the label column.
    const [track, parts, label] = await percent.getByRole('listitem').first().evaluate(li => ['.active-bar-track', '.active-bar-parts', '.active-chart-label'].map(s => li.querySelector(s)!.getBoundingClientRect()).map(r => ({ top: r.top, bottom: r.bottom, left: r.left, right: r.right })));
    expect(parts!.top).toBeGreaterThanOrEqual(track!.bottom - 1);
    expect(parts!.left).toBeGreaterThanOrEqual(label!.right);

    await doc.getByRole('slider', { name: 'Fees, % a year' }).fill('0');
    await expect(items).toHaveText([
      '10 years: Contributed 36,000, Growth 12,742; total 48,742',
      '20 years: Contributed 72,000, Growth 64,032; total 136,032',
      '30 years: Contributed 108,000, Growth 184,354; total 292,354',
    ]);
    await expect(items.first().locator('rect')).toHaveCount(2);
    await expect(key.getByText('Lost to fees')).toBeHidden();
    // The "Without fees" bar has show="fee > 0": it is gone, from sight and from the list.
    await expect(percent.getByRole('listitem')).toHaveCount(1);
    await expect(percent.getByRole('listitem')).toHaveText(/^With fees: Contributed 108,000 \(37%\), Growth 184,354 \(63%\)/);
    await doc.getByRole('slider', { name: 'Fees, % a year' }).fill('1');
    await expect(items.first().locator('rect')).toHaveCount(3);
    await expect(percent.getByRole('listitem')).toHaveCount(2);
    expect(await noPageScroll(page)).toBe(true);
  });
}

test('many columns scroll inside the chart, negatives hang below the zero line, at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(server.resolvedUrls!.local[0]!);
  const bars = Array.from({ length: 24 }, (_, i) => `::bar[Year ${i + 1}]\n::segment[In]{value=${(i + 1) * 10}}\n::segment[Out]{value="-${i + 1} * shift"}`).join('\n');
  const source = '```calc\ninput shift = 5 in 0..10\n```\n\n:edit[Shift]{input=shift}\n\n:::bars[Years]{direction=up format=int}\n' + bars + '\n:::\n';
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
  const list = page.getByRole('list', { name: 'Bar chart: Years' });
  await expect(list.getByRole('listitem')).toHaveCount(24);
  expect(await list.evaluate(el => el.scrollWidth > el.clientWidth + 100)).toBe(true);
  expect(await noPageScroll(page)).toBe(true);
  const first = list.getByRole('listitem').first();
  // Fill geometry from the viewBox attributes, as above (Firefox counts the stroke in getBoundingClientRect).
  const [up, down] = await first.locator('rect').evaluateAll(els => els.map(el => {
    const box = (el as SVGRectElement).ownerSVGElement!.getBoundingClientRect();
    const top = box.top + Number(el.getAttribute('y')) * box.height;
    return { top, bottom: top + Number(el.getAttribute('height')) * box.height };
  }));
  const zero = await first.locator('line.active-bar-zero').evaluate(el => {
    const box = (el as SVGLineElement).ownerSVGElement!.getBoundingClientRect();
    return { top: box.top + Number(el.getAttribute('y1')) * box.height };
  });
  expect(Math.abs(up!.bottom - zero.top)).toBeLessThan(1.5);
  expect(Math.abs(down!.top - zero.top)).toBeLessThan(1.5);
  await page.getByRole('spinbutton', { name: 'Shift' }).fill('0');
  await expect(first.locator('rect')).toHaveCount(1);
  await expect(first.locator('line')).toHaveCount(0);
  await expect(first).toHaveText('Year 1: In 10, Out 0; total 10');
});
