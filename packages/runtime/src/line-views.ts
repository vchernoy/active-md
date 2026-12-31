import { sliceColor } from '@vchernoy/remark-active/chart';
import { generatedLine, lineCells, type LineTemplate } from '@vchernoy/remark-active/generator';
import { fromPiece, fromSvgPiece } from './drawing.js';
import type { LiveLabels } from './live-labels.js';
import { rowSpec, rowsSpec } from './row-spec.js';
import { formatOf, type View, type ViewContext } from './view.js';

/**
 * Generated line charts (#365): <figure data-active-chart="line" data-active-row-*> with the x and series expressions
 * on the data table's column headers and each series' color and show= on its legend entry. Everything that depends
 * on values (axis labels, plot, table rows, hidden series, status) is rebuilt from the shared generator code.
 */
export function lineViews(ctx: ViewContext, live: LiveLabels): View[] {
  const { session, all } = ctx;
  const views: View[] = [];
  for (const fig of all<HTMLElement>('figure[data-active-chart="line"]')) {
    const spec = rowSpec(fig);
    const heads = [...fig.querySelectorAll<HTMLElement>('.active-line-data thead th')];
    const key = [...fig.querySelectorAll<HTMLElement>('.active-line-key > li')];
    const yAxis = fig.querySelector<HTMLElement>('.active-line-y');
    const xAxis = fig.querySelector<HTMLElement>('.active-line-x');
    const graph = fig.querySelector<HTMLElement>('.active-line-graph');
    const body = fig.querySelector<HTMLElement>('.active-line-data tbody');
    const status = fig.querySelector<HTMLElement>(':scope > .active-chart-status');
    if (!spec || !yAxis || !xAxis || !graph || !body || heads.length !== key.length + 1 || !key.length) continue;
    const [xHead, ...seriesHeads] = heads as [HTMLElement, ...HTMLElement[]];
    const series = key.map((li, s) => ({ label: seriesHeads[s]!.textContent ?? '', value: seriesHeads[s]!.dataset.activeCell ?? '', color: sliceColor(s, Number(li.dataset.activeColor)), ...(li.dataset.activeShow !== undefined ? { show: li.dataset.activeShow } : {}) }));
    const template: LineTemplate = { ...(xHead.dataset.activeCell !== undefined ? { x: xHead.dataset.activeCell } : {}), series };
    const end = (raw: string | undefined) => { const n = raw === undefined ? NaN : Number(raw); return Number.isFinite(n) ? n : undefined; };
    const min = end(fig.dataset.activeMin), max = end(fig.dataset.activeMax);
    const options = { format: formatOf(fig.dataset.activeFormat), xformat: formatOf(xHead.dataset.activeFormat), locale: ctx.locale, ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), limit: spec.limit, hasUntil: spec.until !== undefined };
    const rows = session.compileRows({ ...rowsSpec(spec, lineCells(template)), missing: true });
    const shows = template.series.map(s => (s.show !== undefined ? session.compile(s.show, 'value') : undefined));
    views.push(live.follow({
      // Series labels with live values (#240) name a series in the status text, so they are read on every update.
      el: fig, deps: new Set([...rows.deps, ...shows.flatMap(c => [...(c?.deps ?? [])]), ...live.deps(seriesHeads)]),
      update: () => {
        const doc = fig.ownerDocument;
        series.forEach((s, i) => { s.label = seriesHeads[i]!.textContent ?? ''; });
        const built = generatedLine(template, rows.evaluate(spec.limit, spec.every), shows.map(c => c?.evaluate()), options);
        yAxis.replaceChildren(...built.yLabels.map(p => fromPiece(doc, p)));
        xAxis.replaceChildren(...built.xLabels.map(p => fromPiece(doc, p)));
        graph.replaceChildren(...(built.drawing ? [fromSvgPiece(doc, built.drawing)] : []));
        body.replaceChildren(...built.rows.map(p => fromPiece(doc, p)));
        key.forEach((li, s) => { li.hidden = !built.shown[s]; seriesHeads[s]!.hidden = !built.shown[s]; });
        // The values the server would draw from, so the page stays the same HTML as a fresh render.
        if (built.values !== undefined) fig.dataset.activeLineValues = built.values;
        else delete fig.dataset.activeLineValues;
        if (status) { status.hidden = !built.status; status.textContent = built.status; }
      },
    }, seriesHeads));
  }
  return views;
}
