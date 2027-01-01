import { expect, test } from '@playwright/test';
import { parseUserNumber } from '@vchernoy/calc';
import type { ViteDevServer } from 'vite';
import { createPlaygroundServer } from './playground-server';
test.use({ locale: 'en-US' });
let server: ViteDevServer;
let url: string;
test.beforeAll(async () => {
  server = await createPlaygroundServer();
  await server.listen();
  url = server.resolvedUrls!.local[0]!;
});
test.afterAll(async () => { await server?.close(); });

// #48, #301: a reader starts, answers, checks and retakes a quiz group in the rendered page.
const quiz = '```calc\ninput a = 3\n```\n\n:::question{type=number}\nIf a = :value[a], what is 4a?\n\n:answer[4 * a]\n:::\n\n' +
  ':::question{type=single points=2}\nWhich is larger?\n\n::choice[$2^{10}$]{correct}\n::choice[$10^3$]\n:::\n\n::quiz-submit[Check]\n';

test('a reader starts and checks a quiz, sees the score and per-question feedback, then retakes', async ({ page }) => {
  await page.goto(url + '?playground');
  await expect(page.locator('#source')).not.toHaveValue('');
  await page.locator('#mode-edit').click();
  await page.locator('#source').fill(quiz);
  // The debounced quiz check reveals a header control and can move View.
  await expect(page.locator('#share-quiz-label')).toBeVisible();
  await expect(page.locator('#problems-title')).toHaveText('No problems');
  await page.locator('#mode-view').click();
  await expect(page.locator('#share-ai')).toBeEnabled();
  const doc = page.locator('#doc');
  // The answer is not in the page before checking.
  expect(await doc.innerHTML()).not.toContain('4 * a');
  await expect(doc.getByText('Quiz · 2 questions')).toBeVisible();
  await doc.getByRole('button', { name: 'Start' }).click();
  await expect(doc.getByRole('textbox', { name: 'Your answer' })).toBeFocused();
  await doc.getByRole('textbox', { name: 'Your answer' }).fill('11');
  await doc.getByRole('group', { name: 'Question 2' }).getByRole('radio').first().check();
  await doc.getByRole('button', { name: 'Check' }).click();
  await expect(doc.getByRole('status').filter({ hasText: 'Score' })).toHaveText('Score: 2 of 3');
  await expect(doc.getByRole('group', { name: 'Question 1' })).toContainText('Not correct (0 of 1)');
  await expect(doc.getByRole('group', { name: 'Question 2' })).toContainText('Correct (2 of 2)');
  await expect(doc.getByRole('textbox', { name: 'Your answer' })).toBeDisabled();
  await doc.getByRole('button', { name: 'Retake' }).click();
  await expect(doc.getByRole('textbox', { name: 'Your answer' })).toBeEnabled();
  await expect(doc.getByRole('textbox', { name: 'Your answer' })).toBeFocused();
  await doc.getByRole('textbox', { name: 'Your answer' }).fill('12');
  await doc.getByRole('group', { name: 'Question 2' }).getByRole('radio').first().check();
  await doc.getByRole('button', { name: 'Check' }).click();
  await expect(doc.getByRole('status').filter({ hasText: 'Score' })).toHaveText('Score: 3 of 3');
});

test('a seeded quiz draws its variant at Start and a new one on Retake (#48, #301)', async ({ page }) => {
  // Force the upper boundary: its displayed seed includes a grouping separator.
  await page.addInitScript(() => {
    const native = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = <T extends ArrayBufferView | null>(values: T): T => {
      if (values instanceof Uint32Array && values.length === 1) { values[0] = 999; return values; }
      return native(values);
    };
  });
  const seeded = '```calc\ninput variant = 1 in 1..1000\na = randInt(variant, 2, 9)\nb = randInt(variant, 2, 9, 1)\n```\n\n' +
    ':::question{type=number}\nVariant :value[variant]: what is :value[a] × :value[b]?\n\n:answer[a * b]\n:::\n\n::quiz-submit[Check]{seed=variant}\n';
  await page.goto(url + '?playground');
  await expect(page.locator('#source')).not.toHaveValue('');
  await page.locator('#mode-edit').click();
  await page.locator('#source').fill(seeded);
  // The debounced quiz check reveals a header control and can move View.
  await expect(page.locator('#share-quiz-label')).toBeVisible();
  await expect(page.locator('#problems-title')).toHaveText('No problems');
  await page.locator('#mode-view').click();
  const doc = page.locator('#doc');
  const outputs = doc.getByRole('group', { name: 'Question 1' }).locator('output');
  const read = async () => (await outputs.allTextContents()).map(text => parseUserNumber(text, 'en-US'));
  await doc.getByRole('button', { name: 'Start' }).click();
  await expect(outputs.first()).toHaveText('1,000');
  const [variant, a, b] = await read();
  expect(variant).toBe(1000);
  await doc.getByRole('textbox', { name: 'Your answer' }).fill(String(a! * b!));
  await doc.getByRole('button', { name: 'Check' }).click();
  await expect(doc.locator('.active-quiz-status')).toHaveText('Score: 1 of 1');
  // Check keeps the variant; Retake draws a different one and the expected answer follows it.
  expect((await read())[0]).toBe(variant);
  await doc.getByRole('button', { name: 'Retake' }).click();
  // The same draw maps to 1 when Retake excludes the previous seed (1000).
  await expect.poll(async () => (await read())[0]).toBe(1);
  const [, a2, b2] = await read();
  await doc.getByRole('textbox', { name: 'Your answer' }).fill(String(a2! * b2!));
  await doc.getByRole('button', { name: 'Check' }).click();
  await expect(doc.locator('.active-quiz-status')).toHaveText('Score: 1 of 1');
});

test('a share link can carry the same questions and answers, checked or not, only when asked (#318)', async ({ page, context }) => {
  const seeded = '```calc\ninput variant = 1 in 1..1000\na = randInt(variant, 2, 9)\nb = randInt(variant, 2, 9, 1)\n```\n\n' +
    ':::question{type=number}\nVariant :value[variant]: what is :value[a] × :value[b]?\n\n:answer[a * b]\n:::\n\n' +
    ':::question{type=single}\nWhich is larger?\n\n::choice[$2^{10}$]{correct}\n::choice[$10^3$]\n:::\n\n::quiz-submit[Check]{seed=variant}\n';
  await page.goto(url + '?playground');
  await expect(page.locator('#source')).not.toHaveValue('');
  await page.locator('#mode-edit').click();
  await page.locator('#source').fill(seeded);
  // The debounced quiz check reveals a header control and can move View.
  await expect(page.locator('#share-quiz-label')).toBeVisible();
  await page.locator('#mode-view').click();
  const doc = page.locator('#doc');
  const outputs = doc.getByRole('group', { name: 'Question 1' }).locator('output');
  await doc.getByRole('button', { name: 'Start' }).click();
  const question = await outputs.allTextContents();
  await doc.getByRole('textbox', { name: 'Your answer' }).fill('7');
  await doc.getByRole('group', { name: 'Question 2' }).getByRole('radio').first().check();

  // Before Check: the recipient gets the same questions and the unchecked answers.
  await expect(page.locator('#share-quiz')).not.toBeChecked();
  await page.locator('#share-quiz').check();
  await page.locator('#share').click();
  await expect(page).toHaveURL(/&quiz=/);
  const before = await context.newPage();
  await before.goto(page.url());
  const theirs = before.locator('#doc');
  await expect(theirs.getByRole('group', { name: 'Question 1' }).locator('output')).toHaveText(question);
  await expect(theirs.getByRole('textbox', { name: 'Your answer' })).toHaveValue('7');
  await expect(theirs.getByRole('group', { name: 'Question 2' }).getByRole('radio').first()).toBeChecked();
  await expect(theirs.getByRole('button', { name: 'Check' })).toBeVisible();
  await expect(before.locator('#status')).toContainText('sender\'s quiz questions and answers');
  await expect(before.locator('#share-quiz')).not.toBeChecked();
  await before.close();

  // After Check: the recipient sees the result too.
  await doc.getByRole('button', { name: 'Check' }).click();
  await expect(doc.locator('.active-quiz-status')).toContainText('Score:');
  const score = await doc.locator('.active-quiz-status').textContent();
  // The link is encoded asynchronously: wait until it replaces the one from before Check.
  const unchecked = page.url();
  await page.locator('#share').click();
  await expect(page).not.toHaveURL(unchecked);
  const after = await context.newPage();
  await after.goto(page.url());
  await expect(after.locator('#doc .active-quiz-status')).toHaveText(score!);
  await expect(after.locator('#doc').getByRole('group', { name: 'Question 1' }).locator('output')).toHaveText(question);
  await expect(after.locator('#doc').getByRole('button', { name: 'Retake' })).toBeVisible();
  await after.close();

  // Unticked: the recipient starts the quiz fresh.
  await page.locator('#share-quiz').uncheck();
  await page.locator('#share').click();
  await expect(page).not.toHaveURL(/&quiz=/);
  const fresh = await context.newPage();
  await fresh.goto(page.url());
  await expect(fresh.locator('#doc').getByRole('button', { name: 'Start' })).toBeVisible();
  await fresh.close();
});


test('quiz-sharing consent survives a view switch but resets for new source (#338)', async ({ page, context }) => {
  await page.goto(url + '?playground');
  await expect(page.locator('#source')).not.toHaveValue('');
  await page.locator('#mode-edit').click();
  await page.locator('#source').fill(quiz);
  // The debounced quiz check reveals a header control and can move View.
  await expect(page.locator('#share-quiz-label')).toBeVisible();
  await page.locator('#mode-view').click();
  await page.locator('#doc').getByRole('button', { name: 'Start' }).click();
  await page.locator('#doc').getByRole('textbox', { name: 'Your answer' }).fill('12');
  await page.locator('#share-quiz').check();
  await page.locator('#mode-edit').click();
  await page.locator('#mode-view').click();
  await expect(page.locator('#share-quiz')).toBeChecked();
  await expect(page.locator('#doc').getByRole('textbox', { name: 'Your answer' })).toHaveValue('12');

  await page.locator('#mode-edit').click();
  await page.locator('#source').fill(quiz.replace('input a = 3', 'input a = 4'));
  await expect(page.locator('#share-quiz')).not.toBeChecked();
  await page.locator('#mode-view').click();
  await page.locator('#doc').getByRole('button', { name: 'Start' }).click();
  await page.locator('#doc').getByRole('textbox', { name: 'Your answer' }).fill('16');
  await page.locator('#share').click();
  await expect(page).toHaveURL(/#doc=/);
  await expect(page).not.toHaveURL(/&quiz=/);
  const recipient = await context.newPage();
  await recipient.goto(page.url());
  await expect(recipient.locator('#doc').getByRole('button', { name: 'Start' })).toBeVisible();
  await recipient.close();

  await page.locator('#share-quiz').check();
  await page.locator('#share').click();
  await expect(page).toHaveURL(/&quiz=/);
  const optedIn = await context.newPage();
  await optedIn.goto(page.url());
  await expect(optedIn.locator('#doc').getByRole('textbox', { name: 'Your answer' })).toHaveValue('16');
  await optedIn.close();
});

test('replacing source with the in-place example clears quiz-sharing consent (#338)', async ({ page }) => {
  await page.goto(url + '?playground');
  await expect(page.locator('#source')).not.toHaveValue('');
  await page.locator('#mode-edit').click();
  await page.locator('#source').fill(quiz);
  await expect(page.locator('#share-quiz')).toBeVisible();
  await page.locator('#share-quiz').check();
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#examples').selectOption('compound-interest');
  await expect(page.locator('#status')).toHaveText('Example loaded.');
  await expect(page.locator('#share-quiz')).not.toBeChecked();
});
