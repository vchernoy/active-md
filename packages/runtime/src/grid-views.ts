import { gridFilled } from '@vchernoy/remark-active/visuals';
import type { View, ViewContext } from './view.js';

/** Grids (#169): <figure data-active-chart="grid" data-active-grid="expr"> with fixed cells. */
export function gridViews(ctx: ViewContext): View[] {
  const { session, all } = ctx;
  const views: View[] = [];
  for (const fig of all<HTMLElement>('figure[data-active-chart="grid"]')) {
    const compiled = session.compile(fig.dataset.activeGrid ?? '', 'value');
    const cells = [...fig.querySelectorAll<HTMLElement>('.active-grid-cell')];
    const text = fig.querySelector<HTMLElement>('.active-grid-text');
    views.push({
      el: fig, deps: compiled.deps,
      update: () => {
        const r = compiled.evaluate();
        const filled = r.kind === 'error' ? r.message : gridFilled(r.value, cells.length);
        cells.forEach((cell, i) => cell.classList.toggle('active-grid-on', typeof filled === 'number' && i < filled));
        if (text) {
          const message = typeof filled === 'number' ? `${filled} of ${cells.length}` : `⚠ ${filled}`;
          if (text.textContent !== message) text.textContent = message;
          text.classList.toggle('active-error', typeof filled === 'string');
        }
      },
    });
  }
  return views;
}
