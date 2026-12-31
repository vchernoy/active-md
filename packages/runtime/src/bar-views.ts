import { parseFormat, type Format } from '@vchernoy/calc';
import type { BarDirection } from '@vchernoy/remark-active/chart';
import type { BarFigure } from './bar-figure.js';
import { generatedBarView } from './generated-bar-views.js';
import type { LiveLabels } from './live-labels.js';
import { plainBarView } from './plain-bar-views.js';
import { stackedBarView } from './stacked-bar-views.js';
import type { TextViewContext, View } from './view.js';

/**
 * Bar charts (#160, #364): <figure data-active-chart="bars"> with <li data-active-bar="expr"> rows, or with
 * data-active-bar-stack, rows of <span data-active-segment="expr"> parts. show= hides a bar or a segment.
 */
export function barViews(ctx: TextViewContext, live: LiveLabels): View[] {
  const views: View[] = [];
  for (const fig of ctx.all<HTMLElement>('figure[data-active-chart="bars"]')) {
    const parsed = parseFormat(fig.dataset.activeFormat);
    const format: Format = typeof parsed === 'string' ? { kind: 'auto' } : parsed;
    const rawMax = Number(fig.dataset.activeBarMax);
    const max = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : undefined;
    const direction: BarDirection = fig.dataset.activeBarDirection === 'up' ? 'up' : 'right';
    const figure: BarFigure = { fig, format, max, direction };
    const view = fig.dataset.activeRowFrom !== undefined || fig.dataset.activeRowRows !== undefined ? generatedBarView(ctx, figure)
      : fig.dataset.activeBarStack === undefined ? plainBarView(ctx, figure)
        : stackedBarView(ctx, live, figure);
    if (view) views.push(view);
  }
  return views;
}
