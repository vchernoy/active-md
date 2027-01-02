import { expect, it } from 'vitest';
import { DocumentTooLarge, QuizTooLarge, ValuesTooLarge } from '../src/share';
import { contentsText, shareFailureText } from '../src/share-texts';

it.each([
  ['#doc=a', false, false, 'It opens with authored defaults; tick Include my values to send yours.'],
  ['#doc=a&in=b', true, false, 'It includes your current values.'],
  ['#doc=a&s=b', true, false, 'It includes your current values.'],
  ['#doc=a&in=b&quiz=c', true, true, 'It includes your current values and your quiz questions and answers.'],
  ['#doc=a&quiz=c', false, true, 'It includes your quiz questions and answers.'],
  ['#doc=a', true, false, 'It opens with authored defaults. There were no values to include.'],
  ['#doc=a', false, true, 'It opens with authored defaults. No quiz was started, so there were no answers to include.'],
  ['#doc=a', true, true, 'It opens with authored defaults. There were no values to include. No quiz was started, so there were no answers to include.'],
  ['#doc=a&in=b', true, true, 'It includes your current values. No quiz was started, so there were no answers to include.'],
  ['#doc=a&quiz=c', true, true, 'It includes your quiz questions and answers. There were no values to include.'],
])('says what %s carries (values asked: %s, quiz asked: %s)', (hash, values, quiz, text) => {
  expect(contentsText(hash, { values, quiz })).toBe(text);
});

it('says why there is no link, with numbers in the page\'s language', () => {
  expect(shareFailureText(new DocumentTooLarge(1_234_567), 'en-US')).toBe('This document is too large for a link (1,234,567 bytes; the limit is 1,000,000).');
  expect(shareFailureText(new ValuesTooLarge(1001), 'de-DE')).toBe('This document has too many values to include in a link (1.001); untick Include my values to share it with authored defaults.');
  expect(shareFailureText(new QuizTooLarge(), 'en-US')).toBe('Your quiz answers are too long to include in a link; untick Include my quiz answers to share the quiz fresh.');
  for (const error of [new ReferenceError('CompressionStream is not defined'), undefined]) expect(shareFailureText(error, 'en-US')).toBe('This browser can\'t make share links.');
});
