import { expect, test } from '@playwright/test';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';
let server: ViteDevServer;
test.beforeAll(async () => { server = await createPlaygroundServer(); await server.listen(); });
test.afterAll(async () => { await server?.close(); });

// The percentages practice example: a seeded quiz that a reader starts, answers correctly, then retakes.
test('the percent quiz example grades correct answers for the drawn variant', async ({ page }) => {
  await page.goto(server.resolvedUrls!.local[0]! + '?example=percent-quiz');
  const doc = page.locator('#doc');
  // Before Start the questions are hidden behind one intro line (#301).
  await expect(doc.getByText('Quiz · 4 questions')).toBeVisible();
  await expect(doc.getByRole('group', { name: 'Question 1' })).toBeHidden();
  await doc.getByRole('button', { name: 'Start' }).click();
  await expect(doc.getByRole('button', { name: 'Check' })).toBeEnabled();
  const read = async (name: string) => Number((await doc.locator(`output[data-active-value="${name}"]`).first().textContent())!.replace(/[^\d.]/g, ''));
  const p = await read('p'); const d = await read('d'); const r = await read('r');
  expect(p % 5).toBe(0);
  await doc.getByRole('group', { name: 'Question 1' }).getByRole('textbox', { name: 'Your answer' }).fill(String(p * (1 - d / 100)));
  await doc.getByRole('group', { name: 'Question 2' }).getByRole('textbox', { name: 'Your answer' }).fill((p * (1 + r / 100) * (1 - r / 100)).toFixed(2));
  await doc.getByRole('group', { name: 'Question 3' }).getByRole('radio', { name: 'They are equal' }).check();
  const q4 = doc.getByRole('group', { name: 'Question 4' });
  for (const box of await q4.getByRole('checkbox').all()) {
    if (!(await box.evaluate(el => el.closest('label')!.textContent!.includes('2.5')))) await box.check();
  }
  await doc.getByRole('button', { name: 'Check' }).click();
  await expect(doc.locator('.active-quiz-status')).toHaveText('Score: 5 of 5');
  await doc.getByRole('button', { name: 'Retake' }).click();
  await expect(doc.getByRole('button', { name: 'Check' })).toBeEnabled();
  // The answer key never reaches the page.
  expect(await doc.innerHTML()).not.toContain('p * (1 - d / 100)');
});
