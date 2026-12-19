import { expect, test } from '@playwright/test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';

let server: ViteDevServer;
test.beforeAll(async () => { server = await createPlaygroundServer(); await server.listen(); });
test.afterAll(async () => { await server?.close(); });

const TITLE = 'This month\'s budget, line by line';

for (const style of ['', 'chalkboard']) {
  test(`budget table: units in the cells, the sign before the prefix, and a hidden caption that still names the table${style ? ` (${style})` : ''}`, async ({ page }) => {
    await page.goto(server.resolvedUrls!.local[0]! + '?example=household-budget');
    const doc = page.locator('#doc');
    await expect(doc.locator('h1')).toBeVisible();
    if (style) await page.locator('#doc-style').selectOption(style);

    // The title is not on screen, and it is still the name of the table and of its scroll region (#607).
    const table = doc.getByRole('table', { name: TITLE });
    const region = doc.getByRole('region', { name: TITLE });
    await expect(table).toBeVisible();
    await expect(region).toHaveAttribute('tabindex', '0');
    const caption = table.locator('caption');
    await expect(caption).toHaveText(TITLE);
    await expect(caption).toHaveClass('active-chart-title active-visually-hidden');
    expect(await region.ariaSnapshot()).toContain(TITLE);

    const row = (name: string) => table.getByRole('row', { name: new RegExp(`^${name} `) }).getByRole('cell');
    await expect(table.getByRole('rowheader')).toHaveText(['Pay', 'Rent', 'Food', 'Transport', 'Everything else', 'Left over']);
    await expect(row('Pay')).toHaveText(['$4,200', '150.0 h', '100.0%']);
    await expect(row('Rent')).toHaveText(['-$1,450', '-51.8 h', '-34.5%']);
    await expect(row('Left over')).toHaveText(['$1,550', '55.4 h', '36.9%']);

    // The caption is a clipped 1px box out of the flow: the header row starts where the table does.
    const layout = () => table.evaluate(el => {
      const c = el.querySelector('caption')!.getBoundingClientRect();
      const css = getComputedStyle(el.querySelector('caption')!);
      const t = el.getBoundingClientRect(), head = el.querySelector('thead')!.getBoundingClientRect();
      return { caption: [c.width, c.height], clip: css.clipPath, position: css.position, gap: head.top - t.top, height: t.height, top: t.top };
    });
    const hidden = await layout();
    expect(Math.max(...hidden.caption)).toBeLessThanOrEqual(1);
    expect([hidden.position, hidden.clip]).toEqual(['absolute', 'inset(50%)']);
    expect(Math.abs(hidden.gap)).toBeLessThan(1);
    expect(await region.evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(true);
    // The same table with its caption shown is taller by the caption's line, so hiding it frees exactly that room.
    await caption.evaluate(el => el.classList.remove('active-visually-hidden'));
    const shown = await layout();
    expect(shown.gap).toBeGreaterThan(15);
    expect(shown.height - hidden.height).toBeCloseTo(shown.gap, 0);
    await caption.evaluate(el => el.classList.add('active-visually-hidden'));
    expect((await layout()).height).toBeCloseTo(hidden.height, 1);

    // Live: a higher rent turns the last line negative; the units stay and the minus sign leads.
    await doc.getByRole('spinbutton', { name: 'Rent' }).fill('5000');
    await expect(row('Rent')).toHaveText(['-$5,000', '-178.6 h', '-119.0%']);
    await expect(row('Left over')).toHaveText(['-$2,000', '-71.4 h', '-47.6%']);
    await expect(doc.getByText('The month ends $2,000 short.')).toBeVisible();
    await expect(caption).toHaveClass('active-chart-title active-visually-hidden');
    await expect(doc.getByRole('table', { name: TITLE })).toBeVisible();
    expect(Math.abs((await layout()).gap)).toBeLessThan(1);
    await expect(doc.locator('.active-error')).toHaveCount(0);
  });
}
