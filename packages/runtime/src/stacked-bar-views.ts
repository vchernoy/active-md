import { STACK_LABELS, type BarDirection, type BarStack, type StackLabels } from '@vchernoy/remark-active/chart';
import { emptyBars, type BarFigure } from './bar-figure.js';
import { drawBar } from './drawing.js';
import type { LiveLabels } from './live-labels.js';
import { stackContent, type StackBarContent, type StackTotal } from './stack-content.js';
import { readStackFigure, type StackBar } from './stack-figure.js';
import type { View, ViewContext } from './view.js';

const setText = (el: HTMLElement, text: string): void => { if (el.textContent !== text) el.textContent = text; };

function showTotal(el: HTMLElement, { text, error, quiet, absent }: StackTotal): void {
  setText(el, text);
  el.classList.toggle('active-error', error);
  el.classList.toggle('active-visually-hidden', quiet);
  const prefix = el.previousElementSibling as HTMLElement | null;
  if (prefix) prefix.hidden = absent;
}

function showBar({ li, track, total, segments }: StackBar, content: StackBarContent, zero: number | undefined, direction: BarDirection): void {
  li.hidden = content.hidden;
  segments.forEach(({ el }, s) => {
    const { hidden, text } = content.parts[s]!;
    el.hidden = hidden;
    setText(el, text);
  });
  if (total) showTotal(total, content.total);
  if (track) drawBar(track, content.drawn?.map(part => ({ ...part, color: segments[part.segment]!.color })), zero, direction, true);
}

/** Stacked bars (#364): rows of <span data-active-segment="expr"> parts, named by the chart's key. */
export function stackedBarView({ session, locale }: ViewContext, live: LiveLabels, { fig, format, max, direction }: BarFigure): View | undefined {
  const figure = readStackFigure(session, fig);
  if (!figure) return undefined;
  const { bars, key } = figure;
  const stack: BarStack = fig.dataset.activeBarStack === 'percent' ? 'percent' : 'sum';
  const rawLabels = fig.dataset.activeBarLabels as StackLabels | undefined;
  const labels: StackLabels = rawLabels && STACK_LABELS.includes(rawLabels) ? rawLabels : 'total';
  const segmentLabels = key.map(li => li.querySelector<HTMLElement>('.active-chart-label'));
  const showEmpty = emptyBars(fig);
  return live.follow({
    // A segment label with live values (#240) is part of every bar's text, so the chart follows it too.
    el: fig, deps: new Set([...figure.deps, ...live.deps(segmentLabels)]),
    update: () => {
      // Read now: the value views, which run first, have already updated the labels' live values.
      const names = segmentLabels.map(el => el?.textContent ?? '');
      // Each group of results in turn, for all bars: with few of the page's steps left, the order decides which ones fail.
      const shows = bars.map(bar => bar.show?.evaluate());
      const segmentShows = bars.map(bar => bar.segments.map(s => s.show?.evaluate()));
      const values = bars.map(bar => bar.segments.map(s => s.value.evaluate()));
      const content = stackContent({ shows, segmentShows, values }, names, { stack, labels, format, locale, max });
      key.forEach((li, s) => { li.hidden = !content.key[s]; });
      bars.forEach((bar, b) => showBar(bar, content.bars[b]!, content.zero, direction));
      showEmpty(content.bars.every(bar => bar.hidden));
    },
  }, segmentLabels);
}
