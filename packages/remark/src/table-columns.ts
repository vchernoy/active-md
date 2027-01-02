import type { Format } from '@vchernoy/calc';
import type { ContainerDirective, LeafDirective } from 'mdast-util-directive';
import { MAX_UNIT_LENGTH, cellUnits, unitFits, unitText, type CellUnits } from './cell-text.js';
import type { CellTone } from './cell-tone.js';
import type { ChartProblem } from './chart-items.js';
import type { ControlLabelFn, FormatAttrFn } from './directive-context.js';
import { MAX_COLUMNS } from './generated-table.js';

type Attributes = Record<string, string | null | undefined>;

/**
 * A ::col[Header]{value=expr format? prefix? suffix? good? bad?} line. `spec`: its own format as written. `units` are literal
 * texts around a number (#607), and `tone` the conditions that color a cell, as on :value (#605).
 */
export type Column = { header: string; expression: string; format: Format; spec?: string; units?: CellUnits; tone?: CellTone; node: LeafDirective };
export type ColumnsContext = { controlLabel: ControlLabelFn; formatAttribute: FormatAttrFn };

/** Reads the lines of a :::table. `format` is that of the table. */
export function readColumns(lines: ContainerDirective['children'], format: Format, ctx: ColumnsContext): Column[] | ChartProblem {
  const columns: Column[] = [];
  for (const line of lines) {
    if (line.type !== 'leafDirective' || line.name !== 'col') return { problem: 'table children must be ::col[Header]{value=expression}', where: line };
    const column = readColumn(line, format, ctx);
    if (typeof column === 'string') return { problem: column, where: line };
    columns.push(column);
  }
  return columns.length && columns.length <= MAX_COLUMNS ? columns : { problem: `table needs 1 to ${MAX_COLUMNS} columns` };
}

/** A string is the problem. */
function readColumn(line: LeafDirective, tableFormat: Format, ctx: ColumnsContext): Column | string {
  const attrs = line.attributes ?? {};
  if (Object.keys(attrs).some(key => !['value', 'format', 'prefix', 'suffix', 'good', 'bad'].includes(key)) || !attrs.value?.trim()) return 'each column needs value= with a calc expression over row, and optionally format=, prefix=, suffix=, good= and bad=';
  const header = ctx.controlLabel(line).trim();
  if (!header) return 'each column needs a nonempty bracket header, e.g. ::col[Year]{value=row.year}';
  const format = attrs.format === undefined ? tableFormat : ctx.formatAttribute(attrs.format);
  if (typeof format === 'string') return `column "${header}": ${format}`;
  const units = readUnits(attrs);
  if (typeof units === 'string') return `column "${header}": ${units}`;
  const tone = readTone(attrs);
  if (typeof tone === 'string') return `column "${header}": ${tone}`;
  return { header, expression: attrs.value.trim(), format, ...(attrs.format !== undefined ? { spec: attrs.format ?? '' } : {}), ...(units ? { units } : {}), ...(tone ? { tone } : {}), node: line };
}

/** Bounded, since every row repeats them. */
function readUnits(attrs: Attributes): CellUnits | string | undefined {
  for (const name of ['prefix', 'suffix'] as const) {
    const text = unitText(attrs[name]);
    if (text !== undefined && !unitFits(text)) return `${name} can have at most ${MAX_UNIT_LENGTH} characters`;
  }
  return cellUnits(attrs.prefix, attrs.suffix);
}

function readTone(attrs: Attributes): CellTone | string | undefined {
  const tone: CellTone = {};
  for (const key of ['good', 'bad'] as const) {
    if (attrs[key] === undefined) continue;
    const condition = attrs[key]?.trim();
    if (!condition) return `${key} needs a calc expression over row`;
    tone[key] = condition;
  }
  return Object.keys(tone).length ? tone : undefined;
}
