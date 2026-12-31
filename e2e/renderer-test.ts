import { test as base, expect, type Page } from '@playwright/test';

/** Renderer tests must fail on uncaught errors, including unhandled promise rejections. */
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await use(page);
    expect(errors, 'uncaught browser errors').toEqual([]);
  },
});
export { expect };
export type { Page, Locator } from '@playwright/test';

/** Load the renderer styles on the same Vite origin without starting Playground UI/observers. */
export async function gotoRendererFixture(page: Page, baseUrl: string) {
  const path = '/@fs' + new URL('./renderer-fixture.html', import.meta.url).pathname;
  await page.goto(new URL(path, baseUrl).href);
  await expect(page.locator('body')).toHaveAttribute('data-renderer-fixture', 'ready');
}
