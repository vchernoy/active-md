import { cellUnits, generatedTable, toneCells } from '@vchernoy/remark-active/generator';
import { fromPiece } from './drawing.js';
import { rowSpec, rowsSpec } from './row-spec.js';
import { formatOf, type TextViewContext, type View } from './view.js';

/**
 * Generated tables (#365): <div data-active-chart="table" data-active-row-from|next|until|limit|every> with one
 * <th data-active-cell="expr"> per column. The rows are rebuilt from the shared generator code on every change.
 * A column's units (#607) and tone conditions (#605) are on its header cell, read once here; the caption is constant and never rewritten.
 */
export function tableViews(ctx: TextViewContext): View[] {
  const { session, all } = ctx;
  const views: View[] = [];
  for (const box of all<HTMLElement>('[data-active-chart="table"]')) {
    const spec = rowSpec(box);
    const body = box.querySelector('tbody');
    const status = box.querySelector<HTMLElement>(':scope > .active-chart-status');
    if (!spec || !body) continue;
    const heads = [...box.querySelectorAll<HTMLElement>('thead th[data-active-cell]')];
    const formats = heads.map(th => formatOf(th.dataset.activeFormat ?? box.dataset.activeFormat));
    const units = heads.map(th => cellUnits(th.dataset.activeCellPrefix, th.dataset.activeCellSuffix));
    const tones = heads.map(({ dataset: { activeCellGood: good, activeCellBad: bad } }) => (good || bad ? { ...(good ? { good } : {}), ...(bad ? { bad } : {}) } : undefined));
    const cells = [...heads.map(th => th.dataset.activeCell ?? ''), ...toneCells(tones)];
    const { activeSortBy, activeOrder } = box.dataset;
    const order = activeSortBy && (activeOrder === 'asc' || activeOrder === 'desc') ? activeOrder : undefined;
    if (order && activeSortBy) cells.push(activeSortBy);
    const rows = session.compileRows({ ...rowsSpec(spec, cells), displayColumns: heads.length, missing: heads.length });
    views.push({
      el: box, deps: rows.deps,
      update: () => {
        const built = generatedTable(rows.evaluate(spec.limit, spec.every), formats, ctx.locale, spec.limit, spec.until !== undefined, order, ctx.textOutput, box, units, tones);
        body.replaceChildren(...built.rows.map(row => fromPiece(body.ownerDocument, row)));
        if (status) { status.hidden = !built.status; status.textContent = built.status; }
      },
    });
  }
  return views;
}
