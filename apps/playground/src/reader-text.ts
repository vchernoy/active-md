import { readPage, type Page, type PageReading } from './page-reading';
import { chartBlocks } from './reader-text-charts';
import { conditionLines } from './reader-text-conditions';
import { inputLines } from './reader-text-inputs';
import { valueLines } from './reader-text-values';

export { MAX_COPIED_ROWS } from './reader-text-charts';

/**
 * What the reader sees on a mounted page, as plain text for an AI chat (#639): the title, every input, every visible
 * output, which `:::when` conditions hold, and the rows of tables and charts. It reads the live page, so numbers are
 * formatted as shown. Formulas and names that never appear on the page stay out, and so do quizzes: answers can be
 * personal. Undefined when the document has nothing live to describe.
 */
export function readerText(doc: HTMLElement, page: Page, { locale, hidden }: { locale?: string; hidden?: ReadonlySet<string> } = {}): string | undefined {
  const reading = readPage(doc, page, locale);
  const hasQuiz = doc.querySelector('[data-active-question]') !== null;
  // The order matters: when the page's step limit (#661) is used up, what comes later can't be evaluated.
  const sections = [
    ...section('Inputs', inputLines(doc, page, reading, { hasQuiz, hidden })),
    ...section('Values', valueLines(reading, locale)),
    ...section('Conditions', conditionLines(doc, reading)),
    ...chartBlocks(reading, locale),
  ];
  if (!sections.length) return undefined;
  const quiz = hasQuiz ? ['The document also has a quiz. Its questions, its answers and any input without a control outside it are not included.'] : [];
  return `${[titleOf(reading), ...sections, ...quiz].join('\n\n')}\n`;
}

const section = (title: string, lines: readonly string[]): string[] => (lines.length ? [[title, ...lines].join('\n')] : []);

function titleOf({ visible, text }: PageReading): string {
  const headings = visible('h1, h2, h3, h4, h5, h6').filter(el => !el.closest('[data-footnotes]'));
  return text(headings.find(el => el.tagName === 'H1') ?? headings[0]) || 'ActiveMD document';
}
