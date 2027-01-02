import { formatNumber, parseFormat, type ScalarResult } from '@vchernoy/calc';
import { MISSING_TEXT } from './number-results.js';
import type { Piece } from './pieces.js';
import { StringOutput } from './string-output.js';

/** A part of a bar's label in the template: plain text, or a {{expr | fmt}} placeholder, filled in for each row. */
export type LabelPart = string | { expression: string; format?: string };

/** Checks a label template from the page (`data-active-row-label`): a JSON list of text and placeholders. */
export function parseLabelTemplate(raw: string | undefined): LabelPart[] | undefined {
  if (typeof raw !== 'string' || raw.length > 10_000) return undefined;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return undefined; }
  if (!Array.isArray(value) || value.length > 64) return undefined;
  const ok = value.every(p => typeof p === 'string' || (typeof p === 'object' && p !== null && !Array.isArray(p)
    && typeof (p as { expression?: unknown }).expression === 'string'
    && ((p as { format?: unknown }).format === undefined || typeof (p as { format?: unknown }).format === 'string')
    && Object.keys(p).every(k => k === 'expression' || k === 'format')));
  return ok ? value as LabelPart[] : undefined;
}

/** A row's label: its text, and the same text as markup. */
export type RowLabel = { text: string; content: (Piece | string)[]; error?: string };

/**
 * A row's label: the text with each placeholder's formatted number or string, — for a missing number (#547), or the
 * first placeholder's error.
 * A string (#605) is plain text in a `dir=auto` span of its own, as in `:value`, and counts toward `output`.
 */
export function labelText(parts: readonly LabelPart[], results: readonly ScalarResult[], locale: string | undefined, output = new StringOutput(), view?: object): RowLabel {
  const content: RowLabel['content'] = [];
  const fail = (error: string): RowLabel => ({ text: `⚠ ${error}`, content: [`⚠ ${error}`], error });
  const add = (value: string) => {
    const last = content.length - 1;
    if (typeof content[last] === 'string') content[last] += value;
    else if (value) content.push(value);
  };
  let text = '', i = 0;
  for (const part of parts) {
    if (typeof part === 'string') { text += part; add(part); continue; }
    const raw = results[i++] ?? { kind: 'error', message: 'invalid expression' };
    if (raw.kind === 'string' && part.format !== undefined) return fail('format requires a number');
    const r = output.accept(raw, view);
    if (r.kind === 'error') return fail(r.message);
    if (r.kind === 'string') {
      text += r.value;
      content.push({ tag: 'span', props: { dir: 'auto' }, children: [r.value] });
      continue;
    }
    const parsed = parseFormat(part.format);
    const number = r.kind === 'none' ? MISSING_TEXT : formatNumber(r.value, typeof parsed === 'string' ? { kind: 'auto' } : parsed, locale);
    text += number;
    add(number);
  }
  return { text, content };
}
