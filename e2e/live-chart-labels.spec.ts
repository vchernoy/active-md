import { gotoRendererFixture, expect, test } from './renderer-test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';

let server: ViteDevServer;
test.beforeAll(async () => { server = await createPlaygroundServer(); await server.listen(); });
test.afterAll(async () => { await server?.close(); });

const SOURCE = `\`\`\`calc
input years = 10 in 1..40
y0 = { year: 0, balance: 100 }
\`\`\`

::edit[Years]{input=years}

:::bars[Costs over :value[years] years]
::bar[Rent {{years * 12 | int}}]{value=years}
::bar[Food]{value=4}
:::

:::pie[Split after {{years}} years]
::slice[Stocks]{value=years}
::slice[Bonds]{value=5}
:::

:::line[Growth over :value[years] years]{from=y0 next="row with { year: row.year + 1 }" until="row.year >= 2" limit=5}
::series[Balance at {{years}}]{value="row.balance + years"}
:::
`;

test('live values in chart titles and labels update the charts and their accessible names (#240)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await gotoRendererFixture(page, server.resolvedUrls!.local[0]!);
  const paths = {
    remark: '/@fs' + new URL('../packages/remark/src/index.ts', import.meta.url).pathname,
    runtime: '/@fs' + new URL('../packages/runtime/src/index.ts', import.meta.url).pathname,
  };
  const messages = await page.evaluate(async ({ paths, source }) => {
    const { renderActive } = await import(paths.remark) as typeof import('../packages/remark/src/index.js');
    const { mount } = await import(paths.runtime) as typeof import('../packages/runtime/src/index.js');
    const root = document.createElement('div');
    root.id = 'charts';
    const result = renderActive(source, { locale: 'en-US' });
    root.innerHTML = result.html;
    document.body.replaceChildren(root);
    mount(root, { locale: 'en-US' });
    return result.messages.length;
  }, { paths, source: SOURCE });
  expect(messages).toBe(0);
  const charts = page.locator('#charts');
  await expect(charts.getByRole('list', { name: 'Bar chart: Costs over 10 years' })).toBeVisible();
  await expect(charts.getByRole('img', { name: 'Pie chart: Split after 10 years' })).toBeVisible();
  await expect(charts.locator('.active-bars-list .active-chart-label')).toHaveText(['Rent 120', 'Food']);

  await page.getByRole('spinbutton', { name: 'Years' }).fill('12');
  await expect(charts.getByRole('list', { name: 'Bar chart: Costs over 12 years' })).toBeVisible();
  await expect(charts.getByRole('img', { name: 'Pie chart: Split after 12 years' })).toBeVisible();
  await expect(charts.locator('.active-bars-list .active-chart-label')).toHaveText(['Rent 144', 'Food']);
  await expect(charts.locator('figcaption')).toHaveText(['Costs over 12 years', 'Split after 12 years', 'Growth over 12 years']);
  // The line chart's data table: its caption and series header follow the labels.
  await expect(charts.getByRole('table', { name: 'Growth over 12 years' })).toBeAttached();
  await expect(charts.getByRole('columnheader', { name: 'Balance at 12' })).toBeAttached();
  await expect(charts.locator('.active-line-key .active-chart-label')).toHaveText('Balance at 12');
  // A title-only change must refresh the open scroll group's name without a resize (#392).
  const fig = charts.locator('figure.active-line');
  const data = fig.locator('.active-line-data');
  await data.evaluate(el => { el.style.maxWidth = '80px'; });
  await fig.getByText('Show data').click();
  await expect(data).toHaveAttribute('tabindex', '0');
  await expect(data).toHaveAttribute('aria-label', 'Scrollable data: Growth over 12 years');
  await page.getByRole('spinbutton', { name: 'Years' }).fill('13');
  await expect(data).toHaveAttribute('aria-label', 'Scrollable data: Growth over 13 years');
  await fig.getByText('Show data').click();
  await page.getByRole('spinbutton', { name: 'Years' }).fill('14');
  await expect(data).not.toHaveAttribute('tabindex');
  await expect(data).not.toHaveAttribute('aria-label');
  await fig.getByText('Show data').click();
  await expect(data).toHaveAttribute('aria-label', 'Scrollable data: Growth over 14 years');
  await data.evaluate(el => { el.style.maxWidth = ''; });
  await expect(data).not.toHaveAttribute('tabindex');
  await page.getByRole('spinbutton', { name: 'Years' }).fill('15');
  await expect(data).not.toHaveAttribute('aria-label');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
