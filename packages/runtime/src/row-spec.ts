import { MAX_ROWS, rowsSource, type RowsSource } from '@vchernoy/remark-active/generator';

export type RowSpec = RowsSource & { until?: string; limit: number; every: number };

/** A generated control's row attributes (#365): from and next, or rows (#517) after an optional from; checked, undefined when they don't fit. */
export function rowSpec(el: HTMLElement): RowSpec | undefined {
  const { activeRowFrom: from, activeRowNext: next, activeRowRows: rows, activeRowUntil: until } = el.dataset;
  const limit = Number(el.dataset.activeRowLimit);
  const every = el.dataset.activeRowEvery === undefined ? 1 : Number(el.dataset.activeRowEvery);
  const source: RowsSource | undefined = rows !== undefined ? (next === undefined ? { ...(from !== undefined ? { from } : {}), rows } : undefined) : from !== undefined && next !== undefined ? { from, next } : undefined;
  if (!source || !Number.isInteger(limit) || limit < 1 || limit > MAX_ROWS || !Number.isInteger(every) || every < 1 || every > limit) return undefined;
  return { ...source, ...(until !== undefined ? { until } : {}), limit, every };
}

/** The calc spec of a generated control with these cells. */
export function rowsSpec(spec: RowSpec, cells: readonly string[]) {
  return { ...rowsSource(spec), ...(spec.until !== undefined ? { until: spec.until } : {}), cells };
}
