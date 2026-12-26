import { expect, test, type Page } from '@playwright/test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';

let server: ViteDevServer;
let url: string;
test.beforeAll(async () => {
  server = await createPlaygroundServer();
  await server.listen();
  url = server.resolvedUrls!.local[0]!;
});
test.afterAll(async () => { await server?.close(); });

test('two diagnostics navigate and reveal their caret, even on narrow wrapped source', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + '?playground=edit');
  const source = page.locator('#source');
  const start = '# Ошибка 😀\n\n```calc\na = absentFirst\n```\n\n';
  const padding = ('A long line wrapping in the editor '.repeat(14) + '\n\n').repeat(80);
  const end = '```calc\nb = absentLast\n```\n';
  const document = start + padding + end;
  await source.fill(document);
  const first = page.locator('#problems button').filter({ hasText: 'absentFirst' });
  const last = page.locator('#problems button').filter({ hasText: 'absentLast' });
  await expect(first).toBeVisible();
  await expect(first).toHaveAccessibleName(/^Error: Line /);
  await expect(last).toBeVisible();
  const position = () => source.evaluate(el => {
    const area = el as HTMLTextAreaElement;
    return { at: area.selectionStart, end: area.selectionEnd, top: area.scrollTop };
  });
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(source).toBeFocused();
  let p = await position();
  expect(p.at).toBe(document.indexOf('absentFirst'));
  expect(p.end).toBe(p.at);
  expect(p.top).toBeLessThan(200);
  await expect(page.locator('#source-position')).toHaveText(`Ln 4, Col 5 · ${document.split('\n').length} lines`);
  await last.click();
  await expect(source).toBeFocused();
  p = await position();
  expect(p.at).toBe(document.indexOf('absentLast'));
  expect(p.end).toBe(p.at);
  expect(p.top).toBeGreaterThan(1000);
  await expect(source).toHaveValue(document);
  await source.fill(document.replace('absentLast', '2'));
  await expect(last).toHaveCount(0);
  await expect(first).toBeVisible();
  await source.fill(document.replace('absentLast', '2').replace('absentFirst', '1'));
  await expect(page.locator('#problems-title')).toHaveText('No problems');
});

test('a captured old diagnostic cannot move the selection while new checks are pending', async ({ page }) => {
  await page.goto(url + '?playground=edit');
  const source = page.locator('#source');
  const document = '```calc\nx = absent\n```';
  await source.fill(document);
  const problem = page.locator('#problems button').filter({ hasText: 'absent' });
  await expect(problem).toBeVisible();
  const result = await problem.evaluate((old, updated) => {
    const area = window.document.querySelector<HTMLTextAreaElement>('#source')!;
    area.value = updated;
    area.setSelectionRange(1, 1);
    area.dispatchEvent(new Event('input', { bubbles: true }));
    (old as HTMLButtonElement).click();
    return { selectionStart: area.selectionStart, count: window.document.querySelectorAll('#problems button').length };
  }, 'Heading\n\n' + document);
  expect(result).toEqual({ selectionStart: 1, count: 0 });
  await expect(problem).toContainText('Line 4');
  await problem.click();
  expect(await source.evaluate(el => (el as HTMLTextAreaElement).selectionStart)).toBe(('Heading\n\n' + document).indexOf('absent'));
});


test('caret status follows logical source lines and the active end of a selection, even without diagnostics', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + '?playground=edit');
  const source = page.locator('#source');
  const position = page.locator('#source-position');
  const text = '😀a\n\n\t' + 'long '.repeat(100) + '\nend\n';
  await source.fill(text.replaceAll('\n', '\r\n'));
  await expect(source).toHaveValue(text);
  await expect(position).toHaveText('Ln 5, Col 1 · 5 lines');
  await source.press('Control+Home');
  await expect(position).toHaveText('Ln 1, Col 1 · 5 lines');
  await source.press('ArrowRight');
  await expect(position).toHaveText('Ln 1, Col 3 · 5 lines');
  await source.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(5, 205, 'backward'));
  await expect(position).toHaveText('Ln 3, Col 1 · 5 lines');
  await source.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(5, 205, 'forward'));
  await expect(position).toHaveText('Ln 3, Col 201 · 5 lines');
  await source.fill('');
  await expect(position).toHaveText('Ln 1, Col 1 · 1 line');
  await source.press('Enter');
  await expect(position).toHaveText('Ln 2, Col 1 · 2 lines');
  await page.locator('#mode-view').click();
  await expect(position).toBeHidden();
  await page.locator('#mode-edit').click();
  await expect(position).toHaveText('Ln 2, Col 1 · 2 lines');
  await expect(position).not.toHaveAttribute('aria-live');
});

async function currentLineGeometry(page: Page, line: number): Promise<{ x: number; y: number }> {
  let geometry: { x: number; y: number } | null = null;
  await expect.poll(async () => {
    geometry = await page.evaluate(number => {
      const area = document.querySelector<HTMLTextAreaElement>('#source')!;
      const row = document.querySelector<HTMLElement>('#source-decoration [data-line="' + number + '"]');
      if (!row?.isConnected) return null;
      const style = getComputedStyle(area), sourceRect = area.getBoundingClientRect(), rect = row.getBoundingClientRect();
      const y = rect.top + parseFloat(style.lineHeight) / 2;
      if (rect.height <= 0 || y < sourceRect.top || y >= sourceRect.bottom || y < 0 || y >= innerHeight) return null;
      return { x: sourceRect.left + parseFloat(style.paddingLeft) + 0.25, y };
    }, line);
    return geometry !== null;
  }).toBe(true);
  return geometry!;
}

test('optional logical gutter aligns with native caret through wraps, blanks, tabs, resize and scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + '?playground=edit');
  const source = page.locator('#source');
  const toggle = page.locator('#line-numbers');
  const gutter = page.locator('#source-decoration');
  const row = (line: number) => gutter.locator('[data-line="' + line + '"]');
  const text = '😀a\n\n\t' + 'long wrapped words '.repeat(18) + '\nEnd\n' +
    ('next ' + 'wrap this '.repeat(24) + '\n\n').repeat(25) + 'Last\n';
  await source.fill(text.replaceAll('\n', '\r\n'));
  await expect(source).toHaveValue(text);
  await expect(toggle).not.toBeChecked();
  await expect(gutter.locator('.source-line-number')).toHaveCount(0);
  await toggle.check();
  const clickAtLine = async (line: number) => {
    const at = text.split('\n').slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
    // A ResizeObserver/scroll paint may replace the decorative row between calls.
    // Query its connected, visible geometry in a single browser task.
    const geometry = await currentLineGeometry(page, line);
    await page.mouse.click(geometry.x, geometry.y);
    // Native click affinity at a leading tab can select either side of that tab.
    // It must select this logical line, not a neighboring visual row.
    const actual = await source.evaluate((el: HTMLTextAreaElement) => el.selectionStart);
    expect(actual, 'line ' + line + ' geometry ' + JSON.stringify(geometry)).toBeGreaterThanOrEqual(at);
    expect(actual).toBeLessThanOrEqual(at + text.split('\n')[line - 1]!.length);
    await expect(page.locator('#source-position')).toContainText('Ln ' + line + ',');
  };
  await source.evaluate((el: HTMLTextAreaElement) => { el.scrollTop = 0; });
  await source.scrollIntoViewIfNeeded();
  await expect(row(4)).toBeAttached();
  await expect(row(1).locator('.source-line-number')).toHaveText('1');
  await expect(row(2).locator('.source-line-number')).toHaveText('2');
  // A scheduled paint can replace the row between handle lookup and measurement.
  // Never let a detached/zero-height row count as evidence that wrapping changed.
  const connectedHeight = () => page.evaluate(() => {
    const current = document.querySelector<HTMLElement>('#source-decoration [data-line="3"]');
    const height = current?.isConnected ? current.getBoundingClientRect().height : 0;
    return height > 0 ? height : null;
  });
  let height = 0;
  await expect.poll(async () => {
    height = await connectedHeight() ?? 0;
    return height > 40;
  }).toBe(true);
  await clickAtLine(1);
  await clickAtLine(2);
  await clickAtLine(3);
  await clickAtLine(4);
  await page.setViewportSize({ width: 950, height: 760 });
  await expect.poll(async () => {
    const resized = await connectedHeight();
    return resized !== null && resized < height;
  }).toBe(true);
  await clickAtLine(4);
  const lines = text.split('\n').length;
  await source.evaluate((el: HTMLTextAreaElement) => { el.scrollTop = el.scrollHeight; });
  await expect(row(lines).locator('.source-line-number')).toHaveText(String(lines));
  await clickAtLine(lines);
  await expect(source).toHaveValue(text);
  await page.locator('#mode-view').click();
  await expect(gutter).toBeHidden();
  await expect(toggle).toBeHidden();
  await page.locator('#mode-edit').click();
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await expect(gutter.locator('.source-line-number')).toHaveCount(0);
  await page.reload();
  await expect(toggle).not.toBeChecked();
});

test('diagnostic line marks work without numbers, clear synchronously during edits and follow new positions', async ({ page }) => {
  await page.setViewportSize({ width: 950, height: 760 });
  await page.goto(url + '?playground=edit');
  const source = page.locator('#source');
  const gutter = page.locator('#source-decoration');
  const error = (line: number) => gutter.locator('[data-line="' + line + '"][data-severity="error"]');
  const text = '# Intro 😀\n\n\x60\x60\x60calc\na = absentA\n\x60\x60\x60\n\n\x60\x60\x60calc\nb = absentB\n\x60\x60\x60\n';
  await source.fill(text);
  await expect(page.locator('#line-numbers')).not.toBeChecked();
  await expect(error(4)).toBeAttached();
  await expect(error(8)).toBeAttached();
  await expect(gutter.locator('.source-line-number')).toHaveCount(0);
  await expect(gutter).toHaveAttribute('aria-hidden', 'true');
  await page.locator('#line-numbers').check();
  await expect(error(4).locator('.source-line-number')).toHaveText('4');
  const immediate = await source.evaluate((el: HTMLTextAreaElement, next) => {
    el.value = next;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return document.querySelectorAll('#source-decoration [data-severity]').length;
  }, '\n\n' + text.replace('absentA','1'));
  expect(immediate).toBe(0);
  await expect(error(6)).toHaveCount(0);
  await expect(error(10)).toBeAttached();
  await expect(page.locator('#problems button').filter({ hasText: 'absentB' })).toHaveAccessibleName(/^Error: Line 10:/);
  await page.locator('#problems button').filter({ hasText: 'absentB' }).click();
  await expect(source).toBeFocused();
  expect(await source.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(('\n\n' + text.replace('absentA','1')).indexOf('absentB'));
  await source.fill(text.replace('absentA','1').replace('absentB','2'));
  await expect(page.locator('#problems-title')).toHaveText('No problems');
  await expect(gutter.locator('[data-severity]')).toHaveCount(0);
  await source.fill(':value[1]{ignored=2}');
  await expect(page.locator('#problems button.warning')).toHaveCount(1);
  await expect(gutter.locator('[data-severity="warning"]')).toHaveCount(1);
});


test('line-number preference is independent of content; oversized decoration degrades without losing text', async ({ page }) => {
  await page.goto(url + '?playground=edit');
  const source = page.locator('#source');
  const toggle = page.locator('#line-numbers');
  const layer = page.locator('#source-decoration');
  await source.fill('first\nsecond');
  await source.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(2, 4));
  await toggle.check();
  await expect(layer.locator('.source-line-number')).toHaveCount(2);
  expect(await source.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([2, 4]);
  await page.reload();
  await expect(toggle).toBeChecked();
  await expect(layer.locator('.source-line-number')).toHaveCount(2);
  const large = 'x'.repeat(200_001);
  await source.fill(large);
  await expect(page.locator('#gutter-note')).toBeVisible();
  await expect(layer.locator('.source-line')).toHaveCount(0);
  await expect(source).toHaveValue(large);
  await expect(page.locator('#source-position')).toHaveText('Ln 1, Col 200002 · 1 line');
  await source.fill('small\n');
  await expect(page.locator('#gutter-note')).toBeHidden();
  await expect(layer.locator('.source-line-number')).toHaveCount(2);
});

for (const count of [3001, 20000]) test('logical gutter remains aligned through ' + count + ' supported lines', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + '?playground=edit');
  const source = page.locator('#source');
  const toggle = page.locator('#line-numbers');
  const lines = count === 3001 ? [...Array<string>(3000).fill('a'), ''] :
    Array.from({ length: count }, (_, i) => i === count - 1 ? '' : i % 4096 === 0 ? '\t😀 ' + 'wrapped '.repeat(24) : i % 7 === 0 ? '' : 'x');
  const text = lines.join('\n');
  // Install the deterministic long source in the actual textarea, just as opening
  // a draft does; the input event exercises the normal editor/revision lifecycle.
  await source.evaluate((el: HTMLTextAreaElement, content) => {
    el.value = content;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, text.replaceAll('\n', '\r\n'));
  expect(await source.evaluate((el: HTMLTextAreaElement, expected) => el.value === expected, text)).toBe(true);
  await toggle.check();
  const checkLine = async (line: number) => {
    const start = lines.slice(0, line - 1).reduce((n, content) => n + content.length + 1, 0);
    const at = await currentLineGeometry(page, line);
    await page.mouse.click(at.x, at.y);
    const caret = await source.evaluate((el: HTMLTextAreaElement) => el.selectionStart);
    expect(caret, 'gutter logical line ' + line).toBeGreaterThanOrEqual(start);
    expect(caret).toBeLessThanOrEqual(start + lines[line - 1]!.length);
    await expect(page.locator('#source-position')).toContainText('Ln ' + line + ',');
  };
  await source.scrollIntoViewIfNeeded();
  await source.evaluate((el: HTMLTextAreaElement) => { el.scrollTop = el.scrollHeight / 2; });
  const half = Math.floor(count / 2);
  await expect.poll(async () => {
    const first = await page.locator('#source-decoration .source-line').first().getAttribute('data-line');
    return Number(first);
  }).toBeGreaterThan(half - 100);
  const midpoint = await page.locator('#source-decoration .source-line').nth(5).getAttribute('data-line');
  await checkLine(Number(midpoint));
  await source.evaluate((el: HTMLTextAreaElement) => { el.scrollTop = el.scrollHeight; });
  await expect(page.locator('#source-decoration [data-line="' + count + '"] .source-line-number')).toHaveText(String(count));
  await checkLine(count);
  expect(await source.evaluate((el: HTMLTextAreaElement, expected) => el.value === expected, text)).toBe(true);
  await expect(page.locator('#gutter-note')).toBeHidden();
});
