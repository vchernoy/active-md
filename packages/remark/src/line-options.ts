import type { Format } from '@vchernoy/calc';
import type { ConstantControlValueFn, FormatAttrFn } from './directive-context.js';
import { GENERATOR_KEYS, type Generator } from './generated-rows.js';
import { readGenerator } from './generator-attributes.js';

type Attributes = Record<string, string | null | undefined>;

/** The options of a :::line. Those of the chart are constant; only its rows are live. */
export type LineChartOptions = {
  gen: Generator;
  format: Format;
  xformat: Format;
  /** Fixed ends of the value axis. */
  min?: number;
  max?: number;
  /** The expression for the text of a row on the x axis. */
  x?: string;
  xlabel?: string;
};
export type LineOptionsContext = { formatAttribute: FormatAttrFn; constantControlValue: ConstantControlValueFn };

const OPTIONS: readonly string[] = [...GENERATOR_KEYS, 'format', 'min', 'max', 'x', 'xformat', 'xlabel'];

/** Reads them, or says what is wrong with them. */
export function readLineOptions(attrs: Attributes, ctx: LineOptionsContext): LineChartOptions | string {
  if (Object.keys(attrs).some(key => !OPTIONS.includes(key))) return 'line accepts only from, next, rows, until, limit, every, format, min, max, x, xformat and xlabel';
  const gen = readGenerator(attrs, 'line chart', ctx.constantControlValue);
  if (typeof gen === 'string') return gen;
  const format = ctx.formatAttribute(attrs.format);
  if (typeof format === 'string') return format;
  const xformat = ctx.formatAttribute(attrs.xformat);
  if (typeof xformat === 'string') return `xformat: ${xformat}`;
  const ends = readEnds(attrs, ctx.constantControlValue);
  if (typeof ends === 'string') return ends;
  const x = attrs.x?.trim(), xlabel = attrs.xlabel?.trim();
  if (attrs.x !== undefined && !x) return 'x needs a calc expression over row, e.g. x=row.year';
  if (attrs.xlabel !== undefined && !xlabel) return 'xlabel needs text, e.g. xlabel=Year';
  return { gen, format, xformat, ...ends, ...(x ? { x } : {}), ...(xlabel ? { xlabel } : {}) };
}

function readEnds(attrs: Attributes, constant: ConstantControlValueFn): { min?: number; max?: number } | string {
  const end = (key: 'min' | 'max'): number | undefined | string => {
    if (attrs[key] === undefined) return undefined;
    const parsed = constant((attrs[key] ?? '').trim(), key);
    return typeof parsed === 'string' || Number.isFinite(parsed) ? parsed : `${key} must be a finite number`;
  };
  const min = end('min'), max = end('max');
  if (typeof min === 'string') return min;
  if (typeof max === 'string') return max;
  if (min !== undefined && max !== undefined && !(min < max)) return 'min must be less than max';
  if (min === undefined && max !== undefined && !(max > 0)) return 'max must be greater than 0 (the scale starts at 0 or below); give min too for a scale below 0';
  return { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) };
}
