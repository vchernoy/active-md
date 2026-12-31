import type { LiveLabels } from './live-labels.js';
import type { View, ViewContext } from './view.js';

/**
 * Chart titles with live values (#240): the value views update the caption, and the chart's name follows it. The
 * view is on the caption, since a figure's own view tracks the figure's visibility.
 */
export function chartTitleViews(ctx: ViewContext, live: LiveLabels): View[] {
  const views: View[] = [];
  for (const fig of ctx.all<HTMLElement>('figure[data-active-chart="pie"], figure[data-active-chart="bars"]')) {
    const caption = fig.querySelector<HTMLElement>(':scope > figcaption');
    const named = fig.querySelector<HTMLElement>(':scope > .active-pie-graphic, :scope > .active-bars-list');
    if (!caption || !named || !caption.querySelector('[data-active-value]')) continue;
    const what = fig.dataset.activeChart === 'pie' ? 'Pie chart' : 'Bar chart';
    views.push(live.follow({
      el: caption, deps: new Set(live.deps([caption])),
      update: () => { named.setAttribute('aria-label', `${what}: ${caption.textContent ?? ''}`); },
    }, [caption]));
  }
  return views;
}
