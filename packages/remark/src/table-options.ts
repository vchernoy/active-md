import type { Format } from '@vchernoy/calc';
import type { ConstantControlValueFn, FormatAttrFn } from './directive-context.js';
import { GENERATOR_KEYS, type Generator } from './generated-rows.js';
import { readGenerator } from './generator-attributes.js';

/** The options of a :::table. They are constant; only its rows are live. */
export type TableOptions = {
  gen: Generator;
  /** For the columns without one of their own. */
  format: Format;
  /** caption=hidden keeps the title for assistive technology only (#607). */
  hiddenCaption: boolean;
  /** `by`: the key, an expression over row. */
  sort?: { by: string; order: 'asc' | 'desc' };
};
export type TableOptionsContext = { formatAttribute: FormatAttrFn; constantControlValue: ConstantControlValueFn };

const OPTIONS: readonly string[] = [...GENERATOR_KEYS, 'format', 'sortBy', 'order', 'caption'];

/** Reads them, or says what is wrong with them. */
export function readTableOptions(attrs: Record<string, string | null | undefined>, ctx: TableOptionsContext): TableOptions | string {
  if (Object.keys(attrs).some(key => !OPTIONS.includes(key))) return 'table accepts only from, next, rows, until, limit, every, format, sortBy, order and caption';
  const { caption, order = 'asc' } = attrs;
  if (caption !== undefined && caption !== 'hidden') return `unknown caption "${caption ?? ''}" (use caption=hidden to keep the title for screen readers only, or leave caption out to show it)`;
  const by = attrs.sortBy?.trim();
  if (attrs.sortBy !== undefined && !by) return 'table sortBy needs a numeric key expression';
  if (attrs.order !== undefined && !by) return 'table order needs sortBy';
  if (order !== 'asc' && order !== 'desc') return 'table order must be asc or desc';
  const gen = readGenerator(attrs, 'table', ctx.constantControlValue);
  if (typeof gen === 'string') return gen;
  const format = ctx.formatAttribute(attrs.format);
  if (typeof format === 'string') return format;
  return { gen, format, hiddenCaption: caption === 'hidden', ...(by ? { sort: { by, order } } : {}) };
}
