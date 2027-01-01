import { BAR_LABELS, STACK_LABELS, sliceColor, type BarLabels, type BarStack, type StackLabels } from '@vchernoy/remark-active/chart';
import { barsCells, barsLabelCells, barsMissingCells, generatedBars, parseLabelTemplate, type BarsTemplate } from '@vchernoy/remark-active/generator';
import type { BarFigure } from './bar-figure.js';
import { drawBar, fromPiece } from './drawing.js';
import { rowSpec, rowsSpec } from './row-spec.js';
import type { TextViewContext, View } from './view.js';

/** Generated bars (#365): the figure carries the row generator and the template; rows are rebuilt on every change. */
export function generatedBarView(ctx: TextViewContext, { fig, format, max, direction }: BarFigure): View | undefined {
  const spec = rowSpec(fig);
  const label = parseLabelTemplate(fig.dataset.activeRowLabel);
  const list = fig.querySelector<HTMLElement>('.active-bars-list');
  if (!spec || !label || !list) return undefined;
  const key = [...fig.querySelectorAll<HTMLElement>('.active-bars-key > li')];
  const stacked = fig.dataset.activeBarStack !== undefined;
  const template: BarsTemplate = {
    label, ...(fig.dataset.activeRowShow !== undefined ? { show: fig.dataset.activeRowShow } : {}),
    ...(stacked
      ? { segments: key.map((li, s) => ({ label: li.querySelector('.active-chart-label')?.textContent ?? '', value: li.dataset.activeSegment ?? '', color: sliceColor(s, Number(li.dataset.activeColor)), ...(li.dataset.activeShow !== undefined ? { show: li.dataset.activeShow } : {}) })) }
      : { value: fig.dataset.activeBar ?? '', color: sliceColor(0, Number(fig.dataset.activeBarColor)) }),
  };
  const stack: BarStack = fig.dataset.activeBarStack === 'percent' ? 'percent' : 'sum';
  const rawLabels = fig.dataset.activeBarLabels;
  const labels = stacked ? (rawLabels && STACK_LABELS.includes(rawLabels as StackLabels) ? rawLabels as StackLabels : 'total') : (rawLabels && BAR_LABELS.includes(rawLabels as BarLabels) ? rawLabels as BarLabels : 'value');
  const status = fig.querySelector<HTMLElement>(':scope > .active-chart-status');
  const rows = ctx.session.compileRows({ ...rowsSpec(spec, barsCells(template)), displayColumns: barsLabelCells(template), missing: barsMissingCells(template) });
  return {
    el: fig, deps: rows.deps,
    update: () => {
      const built = generatedBars(template, rows.evaluate(spec.limit, spec.every), { stack, labels, format, locale: ctx.locale, max, limit: spec.limit, hasUntil: spec.until !== undefined }, ctx.textOutput, fig);
      const items = built.items.map(item => fromPiece(list.ownerDocument, item) as HTMLElement);
      items.forEach((li, b) => {
        const track = li.querySelector<HTMLElement>('.active-bar-track');
        if (track && built.tracks[b]) drawBar(track, built.tracks[b], built.zero, direction, stacked);
      });
      list.replaceChildren(...items);
      list.hidden = built.empty;
      // The values the server would draw from, so the page stays the same HTML as a fresh render.
      if (built.values !== undefined) fig.dataset.activeBarValues = built.values;
      else delete fig.dataset.activeBarValues;
      key.forEach((li, s) => { li.hidden = !built.key[s]; });
      if (status) { status.hidden = !built.status; status.textContent = built.status; }
    },
  };
}
