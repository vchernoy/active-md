// A page written by hand for the parts of readerText, with a session that knows some results and notes what was evaluated.
import type { InputValue } from '@vchernoy/calc';
import type { NumberResult } from '@vchernoy/remark-active/chart';
import { readPage, type Page } from '../src/page-reading';

type Program = Page['program'];

export function reading(html: string, { results = {}, inputs = {}, program = {}, locale = 'en-US' }: {
  results?: Record<string, number | null>; inputs?: Record<string, InputValue>; program?: object; locale?: string;
} = {}) {
  const doc = document.createElement('article');
  doc.innerHTML = html;
  const evaluated: string[] = [];
  const compile = (expression: string) => ({ evaluate(): NumberResult {
    evaluated.push(expression);
    const value = results[expression];
    return value === undefined ? { kind: 'error', message: `unknown ${expression}` } : value === null ? { kind: 'none' } : { kind: 'value', value };
  } });
  const session = { compile, allInputValues: () => new Map(Object.entries(inputs)) } as unknown as Page['session'];
  const page: Page = { session, program: { inputs: [], ...program } as unknown as Program };
  return { doc, page, locale, evaluated, read: readPage(doc, page, locale) };
}
