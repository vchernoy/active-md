import { SHAPE_ARGS, shapeDrawing, shapeProblem, shapeText, type ShapeKind } from '@vchernoy/remark-active/visuals';
import { drawDrawing } from './drawing.js';
import { formatOf, type View, type ViewContext } from './view.js';

/** Shapes (#171): <figure data-active-chart="shape" data-active-shape="triangle" data-active-args='["a","b","90"]'>. */
export function shapeViews(ctx: ViewContext): View[] {
  const { session, all } = ctx;
  const views: View[] = [];
  for (const fig of all<HTMLElement>('figure[data-active-chart="shape"]')) {
    const kind = fig.dataset.activeShape as ShapeKind;
    if (!Object.hasOwn(SHAPE_ARGS, kind)) continue;
    let exprs: unknown;
    try { exprs = JSON.parse(fig.dataset.activeArgs ?? ''); } catch { continue; }
    if (!Array.isArray(exprs) || exprs.length !== SHAPE_ARGS[kind].length || !exprs.every(e => typeof e === 'string')) continue;
    const compiled = (exprs as string[]).map(e => session.compile(e, 'value'));
    const names = (fig.dataset.activeLabels ?? '').split(',');
    const format = formatOf(fig.dataset.activeFormat);
    const box = fig.querySelector<HTMLElement>('.active-visual-graphic');
    const text = fig.querySelector<HTMLElement>('.active-shape-text');
    views.push({
      el: fig, deps: new Set(compiled.flatMap(c => [...c.deps])),
      update: () => {
        const results = compiled.map(c => c.evaluate());
        const failed = results.findIndex(r => r.kind === 'error');
        const values = results.map(r => (r.kind === 'value' ? r.value : NaN));
        const problem = failed >= 0 ? `${SHAPE_ARGS[kind][failed]}: ${(results[failed] as { message: string }).message}` : shapeProblem(kind, values);
        if (box) drawDrawing(box, problem ? undefined : shapeDrawing(kind, values, names), 'active-visual-svg active-shape-svg');
        if (text) {
          const message = problem ? `⚠ ${problem}` : shapeText(kind, values, names, format, ctx.locale);
          if (text.textContent !== message) text.textContent = message;
          text.classList.toggle('active-error', !!problem);
        }
      },
    });
  }
  return views;
}
