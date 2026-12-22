import { expect, test } from '@playwright/test';
import { createPlaygroundServer } from './playground-server';

let server: Awaited<ReturnType<typeof createPlaygroundServer>>;
let url: string;
test.beforeAll(async () => { server = await createPlaygroundServer(); await server.listen(); url = server.resolvedUrls!.local[0]!; });
test.afterAll(async () => { await server.close(); });

test('a first visit shows the start page; writing leads to the editor, and a saved document reopens there', async ({ page }) => {
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Documents you can interact with');
  await expect(page.locator('.bar')).toBeHidden();
  await page.getByRole('link', { name: 'Write your own' }).click();
  await expect(page.locator('#mode-edit')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#source')).toHaveValue(/# Compound interest/);
  await expect(page.locator('#status')).toContainText('example to start from');
  await page.locator('#source').fill('# Mine\n\nHello');
  await page.goto(url);
  await expect(page.locator('#mode-edit')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#source')).toHaveValue('# Mine\n\nHello');
  // The start page stays one click away and keeps the draft.
  await page.getByRole('link', { name: 'active-md', exact: true }).click();
  await page.getByRole('link', { name: 'Continue your document' }).click();
  await expect(page.locator('#source')).toHaveValue('# Mine\n\nHello');
});

test('the direct Playground address still shows the example working, and share links leave it out', async ({ page }) => {
  await page.goto(url + '?playground');
  await expect(page.locator('#mode-view')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#view-pane .active-doc')).toBeVisible();
  await expect(page.locator('#source')).toBeHidden();
  await page.locator('#share').click();
  await expect(page).toHaveURL(/\/#doc=/);
  await page.reload();
  await expect(page.locator('#doc h1')).toHaveText('Compound interest');
});

test('phones: examples start on the first screen, and the editor keeps only its name and Edit/View in view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  const box = async (selector: string) => (await page.locator(selector).first().boundingBox())!;
  const card = await box('.home-card');
  expect(card.y + card.height).toBeLessThanOrEqual(844);
  const label = await box('#home-live .active-input-label');
  const input = await box('#home-live input');
  expect(input.x).toBeGreaterThanOrEqual(label.x + label.width);
  expect(Math.abs(input.y + input.height / 2 - label.y - label.height / 2)).toBeLessThan(6);

  await page.goto(url + '?example=api-throughput');
  await expect(page.locator('#doc h1')).toBeVisible();
  const top = await box('.bar-top');
  const actions = await box('.actions');
  expect(top.height + actions.height).toBeLessThan(130);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // The last control is reachable by scrolling the row, not the page.
  await page.locator('#doc-style').selectOption('notebook');
  await expect(page.locator('#doc')).toHaveAttribute('data-active-style', 'notebook');
  await page.evaluate(() => scrollTo(0, 400));
  await expect.poll(async () => (await box('.bar-top')).y).toBe(0);
  await expect.poll(async () => (await box('.actions')).y).toBeLessThan(0);
  await page.locator('#mode-edit').click();
  await expect(page.locator('#source')).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the start page calculates, opens examples and fits phones (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    const violations: string[] = [];
    page.on('console', message => { if (/Content.Security.Policy/i.test(message.text())) violations.push(message.text()); });
    page.on('pageerror', error => violations.push(error.message));
    await page.goto(url);
    const live = page.locator('#home-live');
    await expect(live).toContainText('you have $21,589.25');
    const rate = page.getByRole('slider', { name: 'Yearly rate' });
    await rate.press('ArrowRight');
    await expect(live).toContainText('you have $22,609.83');

    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    await page.getByRole('button', { name: 'All 21: Finance' }).click();
    await expect(page.getByRole('link', { name: 'Loan schedule' })).toBeVisible();
    for (const [width, columns] of [[1280, 2], [730, 2], [390, 1], [320, 1]] as const) {
      await page.setViewportSize({ width, height: 844 });
      expect(await fits()).toBe(true);
      const lefts = await page.locator('.home-card').evaluateAll(cards => new Set(cards.map(card => Math.round(card.getBoundingClientRect().left))).size);
      expect(lefts).toBe(columns);
      // The result stands beside the controls on wide pages and below them on phones; nothing overlaps or sticks out.
      const inside = await live.evaluate(root => {
        const box = (element: Element) => element.getBoundingClientRect();
        const frame = box(root);
        return [...root.querySelectorAll('input, output, .active-bars')].every(e => box(e).left >= frame.left - 1 && box(e).right <= frame.right + 1);
      });
      expect(inside).toBe(true);
      const controls = (await live.locator('.active-control-group').boundingBox())!;
      const inputs = await live.locator('.active-control-group :is(input, output)').evaluateAll(all => Math.max(...all.map(e => e.getBoundingClientRect().right)));
      const result = (await live.locator('.active-doc > p').boundingBox())!;
      if (width > 720) expect(result.x).toBeGreaterThanOrEqual(inputs);
      else expect(result.y).toBeGreaterThanOrEqual(controls.y + controls.height);
    }

    await page.getByRole('link', { name: 'Will our queue recover after an outage?' }).click();
    await expect(page.locator('#doc h1')).toHaveText('Will our queue recover after an outage?');
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Documents you can interact with');
    expect(violations).toEqual([]);
  });
}
