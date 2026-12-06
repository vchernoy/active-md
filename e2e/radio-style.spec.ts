import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { renderActive } from '../packages/remark/src/index';

// Radio groups read like the other controls: no fieldset frame, legend above the options (#191).
const source = '```calc\ninput plan = 1 in 1..2\ninput x = 0 in 0..10\n```\n\n::edit[Amount]{input=x}\n\n:::radio[Filing status]{input=plan}\n::option[Single]{value=1}\n::option[Married Filing Jointly]{value=2}\n:::\n\nAfter.';
const css = readFileSync(new URL('../packages/runtime/style.css', import.meta.url), 'utf8');

test('radio groups have no frame, a plain legend above the options and keep their group name', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const rendered = renderActive(source, { locale: 'en-US' });
  expect(rendered.messages).toEqual([]);
  await page.setContent(`<style>${css}</style>${rendered.html}`);
  const group = page.getByRole('group', { name: 'Filing status' });
  await expect(group).toBeVisible();
  await expect(group).toHaveCSS('border-top-width', '0px');
  await expect(group).toHaveCSS('padding-left', '0px');
  const legend = await group.locator('legend').boundingBox();
  const first = await group.getByRole('radio', { name: 'Single' }).boundingBox();
  const amount = await page.getByRole('spinbutton', { name: 'Amount' }).boundingBox();
  // The legend sits above the first option, and options start where other controls start.
  expect(legend!.y + legend!.height).toBeLessThanOrEqual(first!.y + 1);
  expect(Math.abs(legend!.x - (await page.getByText('Amount', { exact: true }).boundingBox())!.x)).toBeLessThan(1);
  expect(amount).not.toBeNull();
  // Spacing like a standalone control: a visible gap above and below the group.
  const before = await page.locator('p.active-control').boundingBox();
  const after = await page.getByText('After.', { exact: true }).boundingBox();
  const box = (await group.boundingBox())!;
  expect(box.y - (before!.y + before!.height)).toBeGreaterThan(8);
  expect(after!.y - (box.y + box.height)).toBeGreaterThan(8);
});
