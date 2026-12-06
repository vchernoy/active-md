import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { renderActive } from '../packages/remark/src/index';

// Standalone controls are blocks: each on its own line with paragraph spacing, at any width (#184).
const source = '```calc\ninput balance = 0 in 0..1000000\ninput basis = 0 in 0..1000000\ninput growth = 10 in 0..50\ninput plan = 1 in 1..2\n```\n\n'
  + 'Years: :edit[Years]{input=growth} a year.\n\n'
  + '::edit[Current balance at the start of the year]{input=balance step=100}\n\n'
  + '::edit[Already taxed (basis)]{input=basis step=100}\n\n'
  + '::slider[Growth]{input=growth step=0.5}\n\n'
  + ':::select[Plan]{input=plan}\n::option[One]{value=1}\n::option[Two]{value=2}\n:::\n\nAfter.';
const css = readFileSync(new URL('../packages/runtime/style.css', import.meta.url), 'utf8');

for (const width of [1400, 360]) {
  test(`standalone controls stack with paragraph spacing at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const rendered = renderActive(source, { locale: 'en-US' });
    expect(rendered.messages).toEqual([]);
    await page.setContent(`<style>${css}</style><div class="active-doc">${rendered.html}</div>`);
    const boxes = await page.locator('.active-doc > p').evaluateAll(ps => ps.map(p => { const r = p.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }));
    expect(boxes).toHaveLength(6);
    for (let i = 1; i < boxes.length; i++) {
      // Every block starts below the previous one, with a visible gap (collapsed paragraph margins).
      expect(boxes[i]!.top - boxes[i - 1]!.bottom).toBeGreaterThan(8);
    }
    await page.getByText('Already taxed (basis)', { exact: true }).click();
    await expect(page.getByRole('spinbutton', { name: 'Already taxed (basis)' })).toBeFocused();
  });
}
