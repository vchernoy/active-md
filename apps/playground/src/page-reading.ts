import type { Mounted } from '@vchernoy/active-runtime';
import { MISSING_TEXT, type NumberResult } from '@vchernoy/remark-active/chart';
import { mathBinding, scanPlaceholders, substitute } from '@vchernoy/remark-active/tex';

export type Page = Pick<Mounted, 'session' | 'program'>;

/** Questions and quiz buttons. They stay out of what is copied: answers can be personal. */
export const QUIZ = '[data-active-question], [data-active-quiz-group]';

export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** What a mounted page shows to its reader now. It reads the live page, so numbers are formatted as shown. */
export type PageReading = {
  /** The runtime hides a part with the hidden attribute: a :::when that doesn't hold, a bar with show=0. */
  isVisible(el: Element): boolean;
  /** The visible elements outside quizzes, in the whole document or inside an element. */
  visible(selector: string, inside?: Element): HTMLElement[];
  /** An element's text on one line: no hidden parts or drawings, and formulas as TeX with their current values. */
  text(el: Element | null | undefined): string;
  /** A missing number (#547) is a result here too. */
  evaluate(expression: string): NumberResult;
};

/** Only what the page shows is evaluated again. */
export function readPage(doc: HTMLElement, { session }: Pick<Page, 'session'>, locale: string | undefined): PageReading {
  const isVisible = (el: Element) => !el.closest(`[hidden], ${QUIZ}`);
  const evaluate = (expression: string) => session.compile(expression, 'math', undefined, { missing: true }).evaluate();
  const textOf = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
    if (!(node instanceof Element) || node.tagName.toLowerCase() === 'svg' || node.hasAttribute('hidden')) return '';
    // A flowchart writes "(current)" on every step that can be; CSS shows it only on those that are.
    if (node.classList.contains('active-flow-current') && !node.parentElement?.classList.contains('active-flow-on')) return '';
    const tex = node.getAttribute('data-active-tex');
    if (tex === null) return [...node.childNodes].map(textOf).join('');
    return `$${substitute(tex, scanPlaceholders(tex).matches.map(m => evaluate(mathBinding(m.source).expression)), locale)}$`;
  };
  return {
    isVisible,
    visible: (selector, inside = doc) => [...inside.querySelectorAll<HTMLElement>(selector)].filter(isVisible),
    text: el => (el ? oneLine(textOf(el)) : ''),
    evaluate,
  };
}

/** A result as the page writes it: an error, the dash of a missing number, or the number as `format` gives it. */
export const resultText = (result: NumberResult, format: (value: number) => string): string =>
  result.kind === 'error' ? `⚠ ${result.message}` : result.kind === 'none' ? MISSING_TEXT : format(result.value);
