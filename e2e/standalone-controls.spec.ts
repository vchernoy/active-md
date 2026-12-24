import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { renderActive } from '../packages/remark/src/index';

// Standalone controls are blocks with their own line and spacing (#184); a run of them shares one grid,
// so labels form a column and boxes start at the same x at any width (#189): beside the boxes on wide pages,
// above them on phones.
const source = '```calc\ninput balance = 0 in 0..1000000\ninput basis = 0 in 0..1000000\ninput growth = 10 in 0..50\ninput plan = 1 in 1..2\n```\n\n'
  + 'Years: :edit[Years]{input=growth} a year.\n\n'
  + '::edit[Current balance at the start of this year]{input=balance step=100}\n\n'
  + '::edit[Already taxed (basis)]{input=basis step=100}\n\n'
  + '::slider[Growth]{input=growth step=0.5}\n\n'
  + ':::select[Plan]{input=plan}\n::option[One]{value=1}\n::option[Two]{value=2}\n:::\n\nAfter.';
const css = readFileSync(new URL('../packages/runtime/style.css', import.meta.url), 'utf8');

for (const width of [1400, 390, 320]) {
  test(`a run of standalone controls is aligned and spaced at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const rendered = renderActive(source, { locale: 'en-US' });
    expect(rendered.messages).toEqual([]);
    await page.setContent(`<style>body { margin: 16px; }</style><style>${css}</style>${rendered.html}`);
    // Blocks: the sentence, one group of four controls, the closing sentence, each separated by a gap.
    const blocks = await page.locator('.active-doc > *').evaluateAll(els => els.map(el => { const r = el.getBoundingClientRect(); return { tag: el.tagName, cls: el.className, top: r.top, bottom: r.bottom }; }));
    expect(blocks.map(block => block.cls || block.tag)).toEqual(['P', 'active-control-group', 'P']);
    for (let i = 1; i < blocks.length; i++) expect(blocks[i]!.top - blocks[i - 1]!.bottom).toBeGreaterThan(8);
    const rows = await page.locator('.active-control-group > .active-control').evaluateAll(ps => ps.map(p => {
      const box = p.querySelector('input, select')!.getBoundingClientRect(), row = p.getBoundingClientRect();
      const label = p.querySelector('.active-input-label')!.getBoundingClientRect();
      const output = p.querySelector('output')?.getBoundingClientRect();
      return { top: row.top, bottom: row.bottom, boxLeft: box.left, boxTop: box.top, labelRight: label.right, labelLeft: label.left, labelBottom: label.bottom, outputLeft: output?.left, boxRight: box.right };
    }));
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(Math.abs(row.boxLeft - rows[0]!.boxLeft)).toBeLessThan(1); // every box starts at the same x
      expect(Math.abs(row.labelLeft - rows[0]!.labelLeft)).toBeLessThan(1);
      if (width > 576) expect(row.labelRight).toBeLessThanOrEqual(row.boxLeft); // labels never run under the boxes
      else expect(row.labelBottom).toBeLessThanOrEqual(row.boxTop + 1); // on phones each label sits above its box
      if (row.outputLeft !== undefined) expect(row.outputLeft).toBeGreaterThanOrEqual(row.boxRight); // readout after the range
    }
    for (let i = 1; i < rows.length; i++) expect(rows[i]!.top - rows[i - 1]!.bottom).toBeGreaterThan(8);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByText('Already taxed (basis)', { exact: true }).click();
    await expect(page.getByRole('spinbutton', { name: 'Already taxed (basis)' })).toBeFocused();
  });
}

for (const width of [1400, 390, 320]) {
  test(`long slider readouts in a group stay on the page at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const md = '```calc\ninput amount = 1000000 in 0..1000000000\n```\n\n'
      + '::slider[Amount]{input=amount format=fixed:15}\n\n::slider[Amount again]{input=amount format=fixed:15}';
    const rendered = renderActive(md, { locale: 'en-US' });
    expect(rendered.messages).toEqual([]);
    await page.setContent(`<style>body { margin: 16px; }</style><style>${css}</style>${rendered.html}`);
    await expect(page.locator('.active-control-group output')).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    for (const output of await page.locator('output').all()) expect((await output.boundingBox())!.x + (await output.boundingBox())!.width).toBeLessThanOrEqual(width - 16 + 1);
  });
}

for (const width of [960, 390, 320]) {
  test(`a calculator fieldset with prose and a pie fits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const md = '```calc\ninput amount = 2000 in 0..10000\n```\n\n'
      + '::::controls[Quick estimate]\n::edit[Amount]{input=amount format=int prefix="$"}\n'
      + '::slider[Amount again]{input=amount step=100}\n\nTotal: :value[amount]\n\n'
      + ':::pie[Breakdown]\n::slice[Balance]{value=amount}\n::slice[Other]{value=1000}\n:::\n\n'
      + 'A short assumption. [Full calculator](/more)\n::::';
    const rendered = renderActive(md, { locale: 'en-US' });
    expect(rendered.messages).toEqual([]);
    await page.setContent(`<style>body { margin: 16px; }</style><style>${css}</style>${rendered.html}`);
    const group = page.getByRole('group', { name: 'Quick estimate' });
    await expect(group.getByRole('link', { name: 'Full calculator' })).toBeVisible();
    await expect(group.locator('.active-pie')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const fieldset = (await group.boundingBox())!;
    for (const element of await group.locator('input, .active-pie, a').all()) {
      const r = (await element.boundingBox())!;
      expect(r.x).toBeGreaterThanOrEqual(fieldset.x);
      expect(r.x + r.width).toBeLessThanOrEqual(fieldset.x + fieldset.width + 1);
    }
  });
}
