import { DocumentTooLarge, MAX_DOCUMENT_BYTES, QuizTooLarge, ValuesTooLarge } from './share';
import type { Included } from './share-options';

/** What a new link carries beside the text, and what it doesn't although the reader asked for it. */
export function contentsText(hash: string, asked: Included): string {
  const values = hash.includes('&in=') || hash.includes('&s=');
  const quiz = hash.includes('&quiz=');
  const sent = [values && 'your current values', quiz && 'your quiz questions and answers'].filter(Boolean);
  return [
    sent.length ? `It includes ${sent.join(' and ')}.`
      : !asked.values && !asked.quiz ? 'It opens with authored defaults; tick Include my values to send yours.'
      : 'It opens with authored defaults.',
    asked.values && !values ? 'There were no values to include.' : '',
    asked.quiz && !quiz ? 'No quiz was started, so there were no answers to include.' : '',
  ].filter(Boolean).join(' ');
}

/** Why there is no link, and what to do about it. */
export function shareFailureText(error: unknown, locale: string): string {
  const count = (n: number) => n.toLocaleString(locale);
  if (error instanceof DocumentTooLarge) return `This document is too large for a link (${count(error.bytes)} bytes; the limit is ${count(MAX_DOCUMENT_BYTES)}).`;
  if (error instanceof ValuesTooLarge) return `This document has too many values to include in a link (${count(error.count)}); untick Include my values to share it with authored defaults.`;
  if (error instanceof QuizTooLarge) return 'Your quiz answers are too long to include in a link; untick Include my quiz answers to share the quiz fresh.';
  return 'This browser can\'t make share links.';
}
