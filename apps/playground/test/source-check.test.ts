// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createChanges } from '../src/changes';
import { createSourceCheck } from '../src/source-check';
import { renderedText, stubRender } from './render-stub';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const quiz = ':::question{type=number}\nTen?\n\n:answer[10]\n:::\n\n::quiz-submit[Check]';
function start(text = ':value[missing]') {
  const source = document.createElement('textarea');
  source.value = text;
  const log: unknown[] = [];
  const problems = {
    checking: () => { log.push('checking'); },
    show: (of: string, messages: readonly unknown[]) => { log.push([of, messages.length]); },
    failed: (reason: string) => { log.push(reason); },
  };
  const page = { editing: true };
  const turns = createChanges();
  const { render, asked } = stubRender();
  const check = createSourceCheck({ source, editing: () => page.editing, turns, render, problems, options: { offerQuiz: quiz => { log.push(quiz ? 'quiz' : 'no quiz'); } } });
  return { source, log, page, turns, asked, check };
}

it('shows the problems of the text, and offers to share the answers of its quiz', async () => {
  const { log, asked, check } = start();
  const done = check.now();
  expect(log).toEqual(['checking']);
  expect(asked).toMatchObject([{ text: ':value[missing]', colorCode: false }]);
  asked[0]!.resolve(renderedText(asked[0]!.text));
  await done;
  expect(log).toEqual(['checking', [':value[missing]', 1], 'no quiz']);
});

it('finds the quiz of a text', async () => {
  const { log, asked, check } = start(quiz);
  const done = check.now();
  asked[0]!.resolve(renderedText(quiz));
  await done;
  expect(log).toEqual(['checking', [quiz, 0], 'quiz']);
});

it('says why a text could not be checked', async () => {
  const { log, asked, check } = start();
  const done = check.now();
  asked[0]!.resolve({ kind: 'timeout' });
  await done;
  expect(log).toEqual(['checking', 'Rendering timed out. This document may be too complex. Try simplifying it.', 'no quiz']);
});

it.each<[string, (page: ReturnType<typeof start>) => void]>([
  ['something else is shown', ({ turns }) => turns.add()],
  ['the page shows View', ({ page }) => { page.editing = false; }],
  ['the text is another one', ({ source }) => { source.value = 'other'; }],
])('drops an answer when %s by then', async (_, change) => {
  const page = start();
  const done = page.check.now();
  change(page);
  page.asked[0]!.resolve(renderedText(page.asked[0]!.text));
  await done;
  expect(page.log).toEqual(['checking']);
});

it('drops a cancelled answer', async () => {
  const { log, asked, check } = start();
  const done = check.now();
  asked[0]!.resolve({ kind: 'cancelled' });
  await done;
  expect(log).toEqual(['checking']);
});

it('waits for a pause of 250 ms, and checks the text of that moment', () => {
  const { source, log, asked, check } = start();
  check.soon();
  expect(log).toEqual(['checking']);
  vi.advanceTimersByTime(249);
  check.soon();
  source.value = 'later';
  vi.advanceTimersByTime(249);
  expect(asked).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(asked).toMatchObject([{ text: 'later' }]);
  vi.advanceTimersByTime(1000);
  expect(asked).toHaveLength(1);
});

it('does not check after a pause that was cancelled', () => {
  const { asked, check } = start();
  check.cancel();
  check.soon();
  check.cancel();
  vi.advanceTimersByTime(1000);
  expect(asked).toEqual([]);
});
