import { withinPage } from '@vchernoy/calc';
import { copyOrShow } from './clipboard';
import type { LivePage } from './view-pane';
import { seedNames } from './quiz-seeds';
import { readerText } from './reader-text';

/**
 * Share with your AI (#639): offered in View only, since it describes the page the reader sees. The text is ready before
 * the first await, so Safari still counts the click as permission to use the clipboard.
 */
export function shareWithAI(doc: HTMLElement, page: LivePage | undefined, { fallback, locale, say }: {
  fallback: HTMLDialogElement; locale: string; say: (text: string) => void;
}): void {
  if (!page) return;
  const { mounted, quiz } = page;
  // It evaluates the formulas again, within one step limit (#661).
  const text = withinPage(undefined, () => readerText(doc, mounted, { locale, hidden: seedNames(quiz) }));
  if (text === undefined) say('This document has no inputs or live values to copy.');
  else void copyOrShow(text, fallback, () => say('Copied. Paste it into your AI chat.'));
}
