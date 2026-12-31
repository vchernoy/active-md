import { formatNumber } from '@vchernoy/calc';
import { numberLine, ticksOf, type Mark } from '@vchernoy/remark-active/visuals';
import { drawDrawing } from './drawing.js';
import { formatOf, numberOf, type View, type ViewContext } from './view.js';

/** Number lines (#167): <figure data-active-chart="numberline"> with <li data-active-point|from|to> rows. */
export function numberLineViews(ctx: ViewContext): View[] {
  const { session, all } = ctx;
  const views: View[] = [];
  for (const fig of all<HTMLElement>('figure[data-active-chart="numberline"]')) {
    const min = Number(fig.dataset.activeMin);
    const max = Number(fig.dataset.activeMax);
    const step = fig.dataset.activeTicks === undefined ? undefined : Number(fig.dataset.activeTicks);
    const ticks = Number.isFinite(min) && Number.isFinite(max) && min < max && (step === undefined || step > 0) ? ticksOf(min, max, step) : null;
    if (!ticks) continue;
    const format = formatOf(fig.dataset.activeFormat);
    const rows = [...fig.querySelectorAll<HTMLElement>('li.active-chart-item')].map(li => {
      const point = li.dataset.activePoint;
      const exprs = point !== undefined ? [point] : [li.dataset.activeFrom ?? '', li.dataset.activeTo ?? ''];
      const color = Number(li.dataset.activeColor);
      return { li, point: point !== undefined, compiled: exprs.map(e => session.compile(e, 'value')), color: Number.isInteger(color) && color >= 1 && color <= 8 ? color : 1 };
    });
    const box = fig.querySelector<HTMLElement>('.active-visual-graphic');
    views.push({
      el: fig, deps: new Set(rows.flatMap(r => r.compiled.flatMap(c => [...c.deps]))),
      update: () => {
        const values = rows.map(r => r.compiled.map(c => numberOf(c.evaluate())));
        const failed = values.findIndex(v => v.some(x => typeof x === 'string'));
        rows.forEach((row, i) => {
          const text = row.li.querySelector<HTMLElement>('.active-chart-share');
          if (!text) return;
          const v = values[i]!;
          const message = i === failed ? `⚠ ${v.find(x => typeof x === 'string')}` : failed >= 0 ? '' : v.map(x => formatNumber(x as number, format, ctx.locale)).join(' to ');
          if (text.textContent !== message) text.textContent = message;
          text.classList.toggle('active-error', i === failed);
        });
        const marks: Mark[] = rows.map((row, i) => {
          const v = values[i] as number[];
          return row.point ? { kind: 'point', value: v[0]!, color: row.color } : { kind: 'range', from: v[0]!, to: v[1]!, color: row.color };
        });
        if (box) drawDrawing(box, failed >= 0 ? undefined : numberLine(min, max, ticks, marks, format, ctx.locale), 'active-visual-svg active-numberline-svg');
      },
    });
  }
  return views;
}
