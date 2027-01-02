// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createShareOptions } from '../src/share-options';

function start() {
  const [values, quiz] = [0, 1].map(() => Object.assign(document.createElement('input'), { type: 'checkbox', checked: true })) as [HTMLInputElement, HTMLInputElement];
  const label = document.createElement('label');
  label.hidden = true;
  return { values, quiz, label, options: createShareOptions(values, quiz, label) };
}
const withQuiz = { groups: [{}] };

it('includes nothing on a new visit, whatever the browser restored', () => {
  const { values, quiz, options } = start();
  expect([values.checked, quiz.checked]).toEqual([false, false]);
  expect(options.chosen()).toEqual({ values: false, quiz: false });
});

it('offers quiz answers only for a document with a quiz, and counts the choice only then', () => {
  const { values, quiz, label, options } = start();
  values.checked = quiz.checked = true;
  expect(options.chosen()).toEqual({ values: true, quiz: false });
  options.offerQuiz(withQuiz);
  expect(label.hidden).toBe(false);
  expect(options.chosen()).toEqual({ values: true, quiz: true });
  for (const none of [undefined, { groups: [] }]) {
    options.offerQuiz(none);
    expect(label.hidden).toBe(true);
    expect(options.chosen().quiz).toBe(false);
    options.offerQuiz(withQuiz);
  }
  expect(quiz.checked).toBe(true);
});

it('takes the consent back', () => {
  const { values, quiz, options } = start();
  options.offerQuiz(withQuiz);
  values.checked = quiz.checked = true;
  options.withdraw();
  expect([values.checked, quiz.checked]).toEqual([false, false]);
});
