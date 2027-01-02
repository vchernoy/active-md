import type { Format } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { Root } from 'mdast';
import type { ContainerDirective, LeafDirective } from 'mdast-util-directive';
import { MAX_UNIT_LENGTH, cellUnits, unitFits, unitText, type CellUnits } from './cell-text.js';
import { toneCells, type CellTone } from './cell-tone.js';
import type { ControlLabelFn, Directive, FormatAttrFn, RowsDirectiveContext } from './directive-context.js';
import { GENERATOR_KEYS, rowCapacity } from './generated-rows.js';
import { MAX_COLUMNS, MAX_TABLE_CELLS, generatedTable } from './generated-table.js';
import type { StringOutput } from './string-output.js';

/** What `:::table` needs; `tableCells` and `textOutput` are counts that the whole document shares (#775). */
export type TableContext = RowsDirectiveContext & {
  tableCells: number;
  textOutput: StringOutput;
  formatAttribute: FormatAttrFn;
  titleOf: (node: Directive) => string;
  controlLabel: ControlLabelFn;
};

/**
 * :::table[Title]{from next until? limit every? format? sortBy? order? caption?} with ::col[Header]{value=… format? prefix? suffix? good? bad?}
 * children (#365): generated rows from Calc. The row count is live; columns, format, limit and sort key are
 * constant. Each cell reads `row`. prefix and suffix are literal texts around a numeric cell, and caption=hidden
 * keeps the title for assistive technology only (#607). good and bad are conditions over row, as on :value (#605).
 */
export function renderTable(node: ContainerDirective, ctx: TableContext): void {
  const attrs = node.attributes ?? {};
  const shown = ctx.isVisible(node);
  const fail = (message: string, where: { position?: Root['position'] } = node) => {
    if (shown) ctx.report({ message, severity: 'error' }, ctx.at(where));
    node.data = { hName: 'span', hProperties: { className: ['active-error'], role: 'note' }, hChildren: [{ type: 'text', value: `⚠ ${message}` }] };
    node.children = [];
  };
  if (Object.keys(attrs).some(key => ![...GENERATOR_KEYS, 'format', 'sortBy', 'order', 'caption'].includes(key))) return fail('table accepts only from, next, rows, until, limit, every, format, sortBy, order and caption');
  if (attrs.caption !== undefined && attrs.caption !== 'hidden') return fail(`unknown caption "${attrs.caption ?? ''}" (use caption=hidden to keep the title for screen readers only, or leave caption out to show it)`);
  const sortBy = attrs.sortBy?.trim();
  if (attrs.sortBy !== undefined && !sortBy) return fail('table sortBy needs a numeric key expression');
  if (attrs.order !== undefined && !sortBy) return fail('table order needs sortBy');
  const order = attrs.order === undefined ? 'asc' : attrs.order;
  if (order !== 'asc' && order !== 'desc') return fail('table order must be asc or desc');
  const gen = ctx.generatorOf(attrs, 'table');
  if (typeof gen === 'string') return fail(gen);
  const tableFormat = ctx.formatAttribute(attrs.format);
  if (typeof tableFormat === 'string') return fail(tableFormat);
  const title = ctx.titleOf(node);
  if (!title) return fail('table needs a nonempty bracket title, e.g. :::table[Year by year]');
  const cols = node.children.slice(1);
  const columns: { header: string; expression: string; format: Format; spec?: string; units?: CellUnits; tone?: CellTone; node: LeafDirective }[] = [];
  for (const col of cols) {
    if (col.type !== 'leafDirective' || col.name !== 'col') return fail('table children must be ::col[Header]{value=expression}', col);
    const a = col.attributes ?? {};
    if (Object.keys(a).some(key => !['value', 'format', 'prefix', 'suffix', 'good', 'bad'].includes(key)) || !a.value?.trim()) return fail('each column needs value= with a calc expression over row, and optionally format=, prefix=, suffix=, good= and bad=', col);
    const header = ctx.controlLabel(col).trim();
    if (!header) return fail('each column needs a nonempty bracket header, e.g. ::col[Year]{value=row.year}', col);
    const format = a.format === undefined ? tableFormat : ctx.formatAttribute(a.format);
    if (typeof format === 'string') return fail(`column "${header}": ${format}`, col);
    // Literal text around each number, as on ::edit; bounded, since every row repeats it (#607).
    for (const name of ['prefix', 'suffix'] as const) {
      const text = unitText(a[name]);
      if (text !== undefined && !unitFits(text)) return fail(`column "${header}": ${name} can have at most ${MAX_UNIT_LENGTH} characters`, col);
    }
    const units = cellUnits(a.prefix, a.suffix);
    const tone: CellTone = {};
    for (const key of ['good', 'bad'] as const) {
      if (a[key] === undefined) continue;
      const condition = a[key]?.trim();
      if (!condition) return fail(`column "${header}": ${key} needs a calc expression over row`, col);
      tone[key] = condition;
    }
    columns.push({ header, expression: a.value.trim(), format, ...(a.format !== undefined ? { spec: a.format ?? '' } : {}), ...(units ? { units } : {}), ...(tone.good !== undefined || tone.bad !== undefined ? { tone } : {}), node: col });
  }
  if (!columns.length || columns.length > MAX_COLUMNS) return fail(`table needs 1 to ${MAX_COLUMNS} columns`);
  // Hidden cells give the tone conditions, and last the key, the same row binding, dependencies and budget as each column.
  const tones = columns.map(c => c.tone);
  const cells = [...columns.map(c => c.expression), ...toneCells(tones)];
  /** The tone condition a cell index is, in toneCells order; undefined for a column's value and the key. */
  const toneParts = columns.flatMap((c, column) => (['bad', 'good'] as const).flatMap(key => (c.tone?.[key] !== undefined ? [{ c, column, key }] : [])));
  const toneOf = (part: unknown) => (typeof part === 'number' ? toneParts[part - columns.length] : undefined);
  if (sortBy) cells.push(sortBy);
  // A column shows a missing number (#547); a tone condition and the sort key decide, so they refuse one.
  const rows = ctx.session.compileRows({ ...ctx.rowsSpec(gen, cells), displayColumns: columns.length, missing: columns.length });
  const chain = ctx.chainProblem(rows);
  if (chain) return fail(`table "${title}": ${chain}`);
  const cellProblem = rows.problems.find(p => typeof p.part === 'number' && !toneOf(p.part));
  if (cellProblem) {
    const c = columns[cellProblem.part as number];
    return fail(`table "${title}", ${c ? `column "${c.header}"` : 'sortBy'}: ${cellProblem.diagnostic.message}`, c?.node ?? node);
  }
  for (const index of rows.stringColumns ?? []) {
    const c = columns[index]!;
    const numeric = c.spec !== undefined ? 'format' : c.units?.prefix !== undefined ? 'prefix' : c.units?.suffix !== undefined ? 'suffix' : undefined;
    if (numeric) return fail(`table "${title}", column "${c.header}": ${numeric} requires a number`, c.node);
  }
  // Charged for a table that renders, by the most cells it can show; reported even in a hidden branch.
  const cost = rowCapacity(gen.limit, gen.every) * cells.length;
  if (ctx.tableCells + cost > MAX_TABLE_CELLS) {
    const message = `document exceeds ${MAX_TABLE_CELLS} generated table cells in total (this table can show ${cost})`;
    if (!shown) ctx.report({ message, severity: 'error' }, ctx.at(node));
    return fail(message);
  }
  ctx.tableCells += cost;
  ctx.warnRowShadow(node, 'table');
  const result = shown ? rows.evaluate(gen.limit, gen.every) : undefined;
  const built = result ? generatedTable(result, columns.map(c => c.format), ctx.locale, gen.limit, gen.until !== undefined, sortBy ? order : undefined, ctx.textOutput, undefined, columns.map(c => c.units), tones) : undefined;
  if (result) {
    ctx.reportRows(node, `table "${title}"`, result, gen.limit, gen.until !== undefined);
    ctx.reportRowsLength(node, `table "${title}"`, rows, gen);
    // A condition that doesn't compile leaves the column without a tone, as on :value; it is reported once, not at a row.
    const broken = new Set<string>();
    for (const p of rows.problems) {
      const tone = toneOf(p.part);
      if (!tone) continue;
      broken.add(`${tone.column} ${tone.key}`);
      ctx.report({ message: `table "${title}", column "${tone.c.header}" ${tone.key}: ${p.diagnostic.message}`, severity: 'error' }, ctx.at(tone.c.node));
    }
    for (const e of built!.errors) {
      if (e.tone && broken.has(`${e.column} ${e.tone}`)) continue;
      const c = columns[e.column];
      ctx.report({ message: `table "${title}", ${c ? `column "${c.header}"${e.tone ? ` ${e.tone}` : ''}` : 'sortBy'} (row ${e.row + 1}): ${e.message}`, severity: 'error' }, ctx.at(c?.node ?? node));
    }
  }
  node.children = [];
  node.data = {
    hName: 'div',
    hProperties: { className: ['active-table'], dataActiveChart: 'table', ...ctx.rowProperties(gen), ...(sortBy ? { dataActiveSortBy: sortBy, dataActiveOrder: order } : {}), ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}) },
    hChildren: [
      // The table scrolls sideways inside this box on narrow screens, never the page; keyboard users can focus it to scroll.
      { type: 'element', tagName: 'div', properties: { className: ['active-table-scroll'], role: 'region', tabIndex: 0, ariaLabel: title }, children: [
        { type: 'element', tagName: 'table', properties: {}, children: [
          { type: 'element', tagName: 'caption', properties: { className: ['active-chart-title', ...(attrs.caption === 'hidden' ? ['active-visually-hidden'] : [])] }, children: [{ type: 'text', value: title }] },
          { type: 'element', tagName: 'thead', properties: {}, children: [{ type: 'element', tagName: 'tr', properties: {}, children: columns.map((c): ElementContent => ({
            type: 'element', tagName: 'th', properties: { scope: 'col', dataActiveCell: c.expression, ...(c.spec !== undefined ? { dataActiveFormat: c.spec } : {}), ...(c.units?.prefix !== undefined ? { dataActiveCellPrefix: c.units.prefix } : {}), ...(c.units?.suffix !== undefined ? { dataActiveCellSuffix: c.units.suffix } : {}), ...(c.tone?.good !== undefined ? { dataActiveCellGood: c.tone.good } : {}), ...(c.tone?.bad !== undefined ? { dataActiveCellBad: c.tone.bad } : {}) }, children: [{ type: 'text', value: c.header }],
          })) }] },
          { type: 'element', tagName: 'tbody', properties: {}, children: (built?.rows ?? []).map(ctx.toHast) },
        ] },
      ] },
      { type: 'element', tagName: 'p', properties: { className: ['active-chart-status'], hidden: !built?.status }, children: [{ type: 'text', value: built?.status ?? '' }] },
    ],
  };
}
