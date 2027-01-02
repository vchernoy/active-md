import type { ConstantControlValueFn } from './directive-context.js';
import { MAX_ROWS, type Generator, type RowsSource } from './generated-rows.js';

type Attributes = Record<string, string | null | undefined>;

/**
 * Reads the generator attributes (#365) of a :::table, :::bars or :::line, or says what is wrong with them: from= and next=
 * (live), or rows= (live, an array, #517) after an optional from=; until= (live, optional); limit= (a constant whole number
 * from 1 to MAX_ROWS); every= (a constant from 1 to limit, default 1). `what`: how the messages call the block.
 */
export function readGenerator(attrs: Attributes, what: string, constant: ConstantControlValueFn): Generator | string {
  const source = readSource(attrs, what);
  if (typeof source === 'string') return source;
  const until = attrs.until?.trim();
  if (attrs.until !== undefined && !until) return 'until needs a calc expression over row, e.g. until="row.year >= years"';
  if (attrs.limit === undefined) return `a generated ${what} needs limit=, the most rows it may make (a whole number from 1 to ${MAX_ROWS})`;
  const limit = wholeNumber(attrs, 'limit', MAX_ROWS, String(MAX_ROWS), constant);
  if (typeof limit === 'string') return limit;
  const every = attrs.every === undefined ? 1 : wholeNumber(attrs, 'every', limit, 'limit', constant);
  if (typeof every === 'string') return every;
  return { ...source, ...(until ? { until } : {}), limit, every };
}

function readSource(attrs: Attributes, what: string): RowsSource | string {
  const from = attrs.from?.trim(), next = attrs.next?.trim(), rows = attrs.rows?.trim();
  if (attrs.rows === undefined) {
    return from && next ? { from, next } : `a generated ${what} needs from= (the first row) and next= (the row after row), e.g. from=start next="step(row)", or rows= (an array of rows, e.g. rows=years)`;
  }
  if (!rows) return 'rows needs a calc expression that gives an array of rows, e.g. rows=years';
  if (attrs.next !== undefined) return `a generated ${what} takes next= or rows=, not both: rows= already lists the rows after from=`;
  if (attrs.from !== undefined && !from) return 'from needs a calc expression, the row before the rows, e.g. from=start';
  return { ...(from ? { from } : {}), rows };
}

/** `most`: the largest it can be, which a message calls `mostName`. */
function wholeNumber(attrs: Attributes, key: 'limit' | 'every', most: number, mostName: string, constant: ConstantControlValueFn): number | string {
  const value = constant((attrs[key] ?? '').trim(), key);
  if (typeof value === 'string') return value;
  return Number.isInteger(value) && value >= 1 && value <= most ? value : `${key} must be a whole number from 1 to ${mostName}`;
}

/** The attributes of the element on the page, from which the runtime makes the rows again. */
export function rowProperties({ from, next, rows, until, limit, every }: Generator): Record<string, string> {
  return {
    ...(from !== undefined ? { dataActiveRowFrom: from } : {}), ...(next !== undefined ? { dataActiveRowNext: next } : {}), ...(rows !== undefined ? { dataActiveRowRows: rows } : {}),
    ...(until !== undefined ? { dataActiveRowUntil: until } : {}), dataActiveRowLimit: String(limit), ...(every !== 1 ? { dataActiveRowEvery: String(every) } : {}),
  };
}
