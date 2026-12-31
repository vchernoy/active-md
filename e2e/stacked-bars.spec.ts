import { gotoRendererFixture, expect, test, type Page } from './renderer-test';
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
  await gotoRendererFixture(page, server.resolvedUrls!.local[0]!);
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

async function render(page: Page, source: string) {
  await gotoRendererFixture(page, server.resolvedUrls!.local[0]!);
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
}

test('without subgrid, the value above a column stays centered over it (#372)', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 800 });
  await render(page, ':::bars[Fallback]{direction=up format=int}\n::bar[A]{value=5}\n::bar[B]{value=10}\n:::\n');
  // Browsers here have subgrid, so apply the @supports not (subgrid) block's rules unconditionally, as an older one would.
  await page.evaluate(() => {
    const rules: string[] = [];
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (rule instanceof CSSSupportsRule && rule.conditionText.includes('not (grid-template-columns: subgrid)') && rule.cssText.includes('active-bars-up')) {
          for (const inner of rule.cssRules) rules.push(inner.cssText);
        }
      }
    }
    if (!rules.length) throw new Error('no fallback block found');
    const style = document.createElement('style');
    style.textContent = rules.join('\n');
    document.head.append(style);
  });
  const item = page.getByRole('list', { name: 'Bar chart: Fallback' }).getByRole('listitem').first();
  expect(await item.evaluate(li => getComputedStyle(li).display)).toBe('flex');
  const [value, track] = await item.evaluate(li => ['.active-chart-share', '.active-bar-track'].map(s => {
    const r = li.querySelector(s)!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(li.querySelector(s)!);
    const text = range.getBoundingClientRect();
    return { center: r.left + r.width / 2, textCenter: text.left + text.width / 2 };
  }));
  // The value's text is centered over the column, not pushed to its right edge.
  expect(Math.abs(value!.textCenter - track!.center)).toBeLessThan(2);
});

test('a row of columns is a tab stop only while it overflows, and the keyboard scrolls it (#372)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const bars = Array.from({ length: 24 }, (_, i) => `::bar[Year ${i + 1}]{value=${i + 1}}`).join('\n');
  await render(page, ':::bars[Many]{direction=up}\n' + bars + '\n:::\n\n:::bars[Few]{direction=up}\n::bar[A]{value=1}\n:::\n');
  const many = page.getByRole('list', { name: 'Bar chart: Many' });
  const few = page.getByRole('list', { name: 'Bar chart: Few' });
  await expect(many).toHaveAttribute('tabindex', '0');
  await expect(few).not.toHaveAttribute('tabindex');
  await page.keyboard.press('Tab');
  await expect(many).toBeFocused();
  expect(await many.evaluate(el => getComputedStyle(el).outlineStyle)).toBe('solid');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(() => many.evaluate(el => el.scrollLeft)).toBeGreaterThan(50);
  // Wide enough to fit: no tab stop.
  await page.setViewportSize({ width: 2400, height: 800 });
  await expect(many).not.toHaveAttribute('tabindex');
});

test('all-hidden charts show a neutral status, live (#372)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await render(page, '```calc\ninput on = 1 in 0..1\n```\n\n:edit[On]{input=on}\n\n:::bars[Cols]{direction=up}\n::bar[A]{value=1 show=on}\n:::\n\n:::bars[Stack]\n::bar[A]\n::segment[X]{value=1 show=on}\n:::\n\n:::pie[Pie]\n::slice[A]{value=1 show=on}\n:::\n');
  const statuses = page.locator('figure > .active-chart-status');
  await expect(statuses).toHaveCount(3);
  for (const s of await statuses.all()) await expect(s).toBeHidden();
  const cols = page.getByRole('list', { name: 'Bar chart: Cols' });
  await page.getByRole('spinbutton', { name: 'On' }).fill('0');
  for (const s of await statuses.all()) await expect(s).toHaveText('Nothing to show.');
  for (const s of await statuses.all()) await expect(s).toBeVisible();
  await expect(cols).toBeHidden();
  // The empty column grid takes no room.
  expect(await page.locator('.active-bars-up').evaluate(fig => fig.getBoundingClientRect().height)).toBeLessThan(80);
  await page.getByRole('spinbutton', { name: 'On' }).fill('1');
  await expect(cols.getByRole('listitem')).toHaveText(['A1']);
  for (const s of await statuses.all()) await expect(s).toBeHidden();
});
