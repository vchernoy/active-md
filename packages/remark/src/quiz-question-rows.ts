import type { ContainerDirective, LeafDirective } from 'mdast-util-directive';
import type { RowsSource } from './generated-rows.js';
import { MAX_FLOW_PLACEHOLDERS } from './flow-syntax.js';
import { labelSource } from './plugin-helpers.js';
import { labelBindings, type QuestionCheckContext } from './quiz-question-labels.js';

/** The children that are columns, lines or bars of the generated rows, by container. */
const ROW_ITEMS: Readonly<Record<string, readonly string[]>> = { table: ['col'], line: ['series'], bars: ['bar', 'segment'] };

/** True for the containers that can generate their rows from Calc (#365). */
export const mayGenerateRows = (node: ContainerDirective): boolean => Object.hasOwn(ROW_ITEMS, node.name);

const filled = (v: unknown): v is string => typeof v === 'string' && !!v.trim();

/** from= and next=, or rows= (#517) after an optional from=, as the container itself accepts them. */
function rowsOf({ from, next, rows }: NonNullable<ContainerDirective['attributes']>): RowsSource | undefined {
  if (rows === undefined) return filled(from) && filled(next) ? { from, next } : undefined;
  if (!filled(rows) || next !== undefined) return undefined;
  return from === undefined ? { rows } : filled(from) ? { from, rows } : undefined;
}

/**
 * The generated rows of a table, line or bar chart in a question: the rows themselves, then every expression over `row`.
 * An expression with an error is skipped, since rendering reports it.
 */
export function checkGeneratedRows(node: ContainerDirective, { file, session, checkReads }: QuestionCheckContext): void {
  const attrs = node.attributes ?? {};
  const source = rowsOf(attrs);
  const { until } = attrs;
  if (!source || !(until === undefined || filled(until))) return;
  const spec = (cells: string[]) => ({ ...source, ...(until !== undefined ? { until } : {}), cells });
  const rows = session.compileRows(spec([]));
  // Every cell reads what the rows read, so a problem there is reported once, at the container.
  if (rows.problems.length || !checkReads(node, rows.deps)) return;

  const checkCell = (value: unknown, where: ContainerDirective | LeafDirective, missing = 0): void => {
    if (!filled(value)) return;
    const displayColumns = node.name === 'table' && where.type === 'leafDirective' ? 1 : 0;
    const cell = session.compileRows({ ...spec([value]), displayColumns, missing });
    if (!cell.problems.length) checkReads(where, cell.deps);
  };
  /** A generated bar's label has placeholders over `row`, which are cells too. */
  const checkBarLabel = (bar: LeafDirective): void => {
    const bindings = labelBindings([labelSource(bar, file).trim()], MAX_FLOW_PLACEHOLDERS);
    if (!bindings) return;
    const label = session.compileRows({ ...spec(bindings.map(binding => binding.expression)), displayColumns: bindings.length, missing: true });
    if (!label.problems.length) checkReads(bar, label.deps);
  };

  if (node.name === 'table') checkCell(attrs.sortBy, node);
  if (node.name === 'line') checkCell(attrs.x, node, 1);
  for (const child of node.children) {
    if (child.type !== 'leafDirective' || !ROW_ITEMS[node.name]!.includes(child.name)) continue;
    checkCell(child.attributes?.value, child, 1);
    if (node.name === 'table') for (const key of ['good', 'bad']) checkCell(child.attributes?.[key], child);
    if (node.name === 'bars') checkCell(child.attributes?.show, child);
    if (child.name === 'bar') checkBarLabel(child);
  }
}
