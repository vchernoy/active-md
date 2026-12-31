import { StringOutput } from '@vchernoy/remark-active/generator';
import { textCopies } from './value-views.js';

/** The page's budget for text: all scopes share one, including server-rendered strings that never need a refresh. */
export function pageTextOutput(doc: HTMLElement): StringOutput {
  const textOutput = new StringOutput();
  for (const el of doc.querySelectorAll<HTMLElement>('[data-active-value][dir=auto], [data-active-chart="table"] tbody [dir=auto], figure[data-active-row-label] .active-bars-list [dir=auto]')) {
    const view = el.dataset.activeValue !== undefined ? el : el.closest<HTMLElement>('[data-active-chart]') ?? el;
    textOutput.accept({ kind: 'string', value: el.textContent ?? '' }, view, textCopies(el));
  }
  return textOutput;
}
