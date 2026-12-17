import { expect, test } from '@playwright/test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';
let server: ViteDevServer;
test.beforeAll(async () => { server = await createPlaygroundServer(); await server.listen(); });
test.afterAll(async () => { await server?.close(); });
const open = async (page: import('@playwright/test').Page, id: string) => {
  await page.goto(server.resolvedUrls!.local[0]! + '?example=' + id);
  await expect(page.locator('#doc h1')).toBeVisible();
  return page.locator('#doc');
};

test('free fall: a planet radio sets gravity, and "Somewhere else" reveals a gravity box', async ({ page }) => {
  const doc = await open(page, 'free-fall');
  const t = doc.locator('output[data-active-value="t"]').first();
  await expect(t).toHaveText('2.02');
  await expect(doc.getByRole('spinbutton', { name: 'Gravity in m/s²' })).toBeHidden();
  await doc.getByRole('radio', { name: 'Moon (1.62 m/s²)' }).check();
  await expect(t).toHaveText('4.97');
  await doc.getByRole('radio', { name: 'Somewhere else' }).check();
  const gravity = doc.getByRole('spinbutton', { name: 'Gravity in m/s²' });
  await expect(gravity).toBeVisible();
  await gravity.fill('20'); await gravity.press('Enter');
  await expect(t).toHaveText('1.41');
  await doc.getByRole('group', { name: 'Where' }).getByRole('radio', { name: 'Sun (274.2 m/s²)' }).check();
  await expect(t).toHaveText('0.38');
  await expect(doc.locator('output[data-active-value="v"]').first()).toHaveText('104.7');
  await expect(gravity).toBeHidden();
  await expect(doc.getByText(/The Sun has no solid ground/i)).toBeVisible();
  await doc.getByRole('slider', { name: 'Height in meters' }).fill('1000');
  await expect(t).toHaveText('2.70');
  await expect(doc.locator('output[data-active-value="v"]').first()).toHaveText('740.5');
  await expect(doc.getByRole('list', { name: /Fall time from this height/ }).getByRole('listitem')).toHaveCount(5);
});

test('free fall: the local relativistic speed and horizon update live', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  const doc = await open(page, 'free-fall');
  const finalSpeed = doc.locator('output[data-active-value="relBeta"]');
  const horizon = doc.locator('output[data-active-value="schwarzschildRadius"]');
  const mass = doc.getByRole('spinbutton', { name: 'Black hole mass in solar masses' });
  const finish = doc.getByRole('spinbutton', { name: 'Final radius in Schwarzschild radii' });
  const start = doc.getByRole('spinbutton', { name: 'Start radius divided by final radius' });
  const shortcut = doc.getByText('The shortcut predicts faster than light.', { exact: true });
  await expect(finalSpeed).toHaveText('56.671%');
  await expect(mass).toBeHidden();
  await expect(shortcut).toBeVisible();

  const object = doc.getByRole('group', { name: 'Object' });
  await object.getByRole('radio', { name: 'White dwarf', exact: true }).check();
  await expect(finalSpeed).toHaveText('1.370%');
  await expect(doc.locator('output[data-active-value="endRadius"]')).toHaveText('8,500.00');
  await expect(shortcut).toBeHidden();
  await object.getByRole('radio', { name: 'Brown dwarf', exact: true }).check();
  await expect(finalSpeed).toHaveText('0.138%');
  await expect(doc.locator('output[data-active-value="endRadius"]')).toHaveText('70,000.00');
  await expect(mass).toBeHidden();

  await object.getByRole('radio', { name: 'Sun', exact: true }).check();
  await expect(finalSpeed).toHaveText('0.195%');
  await expect(finish).toBeHidden();
  await expect(shortcut).toBeHidden();

  await doc.getByRole('radio', { name: 'Black hole', exact: true }).check();
  await expect(mass).toBeVisible();
  await expect(horizon).toHaveText('29.53');
  await expect(finalSpeed).toHaveText('97.333%');
  await expect(shortcut).toBeVisible();
  await mass.fill('20'); await mass.press('Enter');
  await expect(horizon).toHaveText('59.07');
  await expect(finalSpeed).toHaveText('97.333%'); // The two radii scale together with mass.
  await mass.fill('0'); await mass.press('Enter');
  await expect(mass).toHaveAttribute('aria-invalid', 'true'); // Zero mass has no horizon (#445).
  await expect(horizon).toHaveText('59.07'); // Keep the prior valid result, not three errors.
  await expect(finalSpeed).toHaveText('97.333%');
  await mass.fill('20'); await mass.press('Enter');
  await expect(mass).not.toHaveAttribute('aria-invalid', 'true');

  await finish.fill('1.001'); await finish.press('Enter');
  await expect(finalSpeed).toHaveText('99.944%');
  await start.fill('0.5'); await start.press('Enter');
  await expect(start).toHaveAttribute('aria-invalid', 'true');
  await expect(finalSpeed).toHaveText('99.944%'); // Keep the prior valid result.
  await start.fill('1'); await start.press('Enter');
  await expect(start).not.toHaveAttribute('aria-invalid', 'true');
  await expect(finalSpeed).toHaveText('0.000%');
  await expect(doc.locator('output[data-active-value="newtonBeta"]')).toHaveText('0.000%');
  await expect(doc.locator('output[data-active-value="constantBeta"]')).toHaveText('0.000%');
  await expect(shortcut).toBeHidden();
  await mass.fill('100000000000'); await mass.press('Enter');
  await start.fill('1000000'); await start.press('Enter');
  await expect(start).not.toHaveAttribute('aria-invalid', 'true');
  await expect(mass).not.toHaveAttribute('aria-invalid', 'true');
  await expect(finalSpeed).toHaveText('99.950%');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('appliance cost: the select sets the power, "Something else" reveals a power box', async ({ page }) => {
  const doc = await open(page, 'electricity-cost');
  const year = doc.locator('output[data-active-value="perYear"]');
  await expect(year).toHaveText('329');
  await doc.getByRole('combobox', { name: 'Appliance' }).selectOption({ label: 'LED bulb (8 W)' });
  await expect(year).toHaveText('1');
  await doc.getByRole('combobox', { name: 'Appliance' }).selectOption({ label: 'Something else' });
  const power = doc.getByRole('spinbutton', { name: 'Power in watts' });
  await expect(power).toBeVisible();
  await power.fill('500'); await power.press('Enter');
  await expect(year).toHaveText('82');
});

test('right triangle: the drawing and the angles follow the sides', async ({ page }) => {
  const doc = await open(page, 'right-triangle');
  await expect(doc.locator('.active-shape-text')).toHaveText('a = 3.00, b = 4.00, c = 5.00, angle 90.00°');
  await expect(doc.locator('output[data-active-value="alpha"]:visible')).toHaveText('36.9');
  const a = doc.getByRole('slider', { name: 'Side a' });
  await a.fill('4');
  await expect(doc.locator('output[data-active-value="alpha"]:visible')).toHaveText('45.0');
  await expect(doc.getByText('Equal sides: both acute angles are 45°.')).toBeVisible();
  const b = doc.getByRole('slider', { name: 'Side b' });
  await a.fill('1000');
  await b.fill('0.1');
  await expect(doc.locator('output[data-active-value="alpha"]:visible')).toHaveText('89.994');
  await expect(doc.locator('output[data-active-value="beta"]:visible')).toHaveText('0.006');
  await a.fill('0.1');
  await b.fill('1000');
  await expect(doc.locator('output[data-active-value="alpha"]:visible')).toHaveText('0.006');
  await expect(doc.locator('output[data-active-value="beta"]:visible')).toHaveText('89.994');
});

test('running pace: times at the same pace follow the result', async ({ page }) => {
  const doc = await open(page, 'running-pace');
  const minutes = doc.getByRole('spinbutton', { name: 'Minutes' });
  await expect(doc.getByRole('row', { name: /Marathon/ })).toContainText('3 h 41 min');
  await minutes.fill('45'); await minutes.press('Enter');
  await expect(doc.getByRole('row', { name: /Marathon/ })).toContainText('3 h 11 min');
  await expect(doc.getByText('Real races are slower')).toBeVisible();
  const km = doc.getByRole('spinbutton', { name: 'Distance in km' });
  await km.fill('50'); await km.press('Enter');
  await expect(doc.getByText('Real races are slower')).toBeHidden();
});

test('monitor: the resolution select picks one record of width and height', async ({ page }) => {
  const doc = await open(page, 'monitor');
  const width = doc.locator('output[data-active-value="screen.width"]');
  const height = doc.locator('output[data-active-value="screen.height"]');
  await expect(width).toHaveText('3,840');
  await expect(height).toHaveText('2,160');
  const resolution = doc.getByRole('combobox', { name: 'Resolution' });
  await resolution.selectOption({ label: 'Ultrawide 1440p — 3440 × 1440 (21:9)' });
  await expect(width).toHaveText('3,440');
  await expect(height).toHaveText('1,440');
  await resolution.selectOption({ label: 'Ultrawide 5K2K — 5120 × 2160 (21:9)' });
  await expect(width).toHaveText('5,120');
  await expect(height).toHaveText('2,160');
});

test('savings: the generated table and columns follow the inputs, with a live number of years', async ({ page }) => {
  const doc = await open(page, 'savings-years');
  const final = doc.locator('output[data-active-value="final.balance"]').first();
  await expect(final).toHaveText('31,382');
  const table = doc.getByRole('table', { name: 'Year by year, in dollars' });
  await expect(table.locator('tbody tr')).toHaveCount(11);
  const add = doc.getByRole('textbox', { name: 'Added each year' }).or(doc.getByRole('spinbutton', { name: 'Added each year' }));
  await add.fill('0'); await add.press('Enter');
  await expect(final).toHaveText('16,289');
  await expect(table.getByRole('row', { name: /^1 / })).toContainText('10,500');
  const years = doc.getByRole('slider', { name: 'Years' });
  await years.fill('3');
  await expect(table.locator('tbody tr')).toHaveCount(4);
  await expect(table.locator('tbody tr').last()).toContainText('11,576');
  // The chart shows every other year and always the last: years 0, 2 and 3.
  await expect(doc.locator('figure.active-bars-up .active-bars-list > li')).toHaveCount(3);
  await expect(doc.locator('figure.active-bars-up .active-bars-list > li').last()).toContainText('Year 3');
});

test('final exam: the quiz array updates its average, count and the needed score live (#376)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  const doc = await open(page, 'final-exam');
  const need = doc.locator('output[data-active-value="need"]');
  await expect(doc.locator('output[data-active-value="average"]')).toHaveText('77.5');
  await expect(doc.locator('output[data-active-value="passed"]')).toHaveText('3');
  await expect(need).toHaveText('83.8');
  const pass = doc.getByRole('spinbutton', { name: 'Passing score' });
  await pass.fill('80'); await pass.press('Enter');
  await expect(doc.locator('output[data-active-value="passed"]')).toHaveText('2');
  const target = doc.getByRole('spinbutton', { name: 'Target grade' });
  await target.fill('99'); await target.press('Enter');
  await expect(doc.getByText('Out of reach')).toBeVisible();
  await expect(need).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
