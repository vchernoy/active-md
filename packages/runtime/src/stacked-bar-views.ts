import { STACK_LABELS, barTextHidden, shownBy, sliceColor, stackLayout, stackState, stackTexts, type BarStack, type StackLabels } from '@vchernoy/remark-active/chart';
import { emptyBars, showOf, type BarFigure } from './bar-figure.js';
import { drawBar } from './drawing.js';
import type { LiveLabels } from './live-labels.js';
import { SHOWS_MISSING, type View, type ViewContext } from './view.js';

/** Stacked bars (#364): rows of <span data-active-segment="expr"> parts, named by the chart's key. */
export function stackedBarView(ctx: ViewContext, live: LiveLabels, { fig, format, max, direction }: BarFigure): View | undefined {
  const { session } = ctx;
  const showEmpty = emptyBars(fig);
  const stack: BarStack = fig.dataset.activeBarStack === 'percent' ? 'percent' : 'sum';
  const rawLabels = fig.dataset.activeBarLabels as StackLabels | undefined;
  const labels: StackLabels = rawLabels && STACK_LABELS.includes(rawLabels) ? rawLabels : 'total';
  const rows = [...(fig.querySelector<HTMLElement>('.active-bars-list')?.children ?? [])].filter((el): el is HTMLElement => el.tagName === 'LI');
  const bars = rows.map(li => {
    const parts = [...li.querySelectorAll<HTMLElement>('[data-active-segment]')];
    return {
      li, show: showOf(session, li), parts, track: li.querySelector<HTMLElement>('.active-bar-track'), total: li.querySelector<HTMLElement>('.active-chart-share'),
      compiled: parts.map(el => session.compile(el.dataset.activeSegment ?? '', 'value', undefined, SHOWS_MISSING)), shows: parts.map(el => showOf(session, el)),
      colors: parts.map((el, s) => sliceColor(s, Number(el.dataset.activeColor))),
    };
  });
  const key = [...fig.querySelectorAll<HTMLElement>('.active-bars-key > li')];
  const segmentLabels = key.map(li => li.querySelector<HTMLElement>('.active-chart-label'));
  if (!bars.every(bar => bar.parts.length === key.length)) return undefined;
  return live.follow({
    // A segment label with live values (#240) is part of every bar's text, so the chart follows it too.
    el: fig, deps: new Set([...bars.flatMap(bar => [bar.show, ...bar.compiled, ...bar.shows].flatMap(c => (c ? [...c.deps] : []))), ...live.deps(segmentLabels)]),
    update: () => {
      // Read now: the value views, which run first, have already updated the labels' live values.
      const names = segmentLabels.map(el => el?.textContent ?? '');
      const barShows = bars.map(bar => bar.show?.evaluate());
      const segShows = bars.map(bar => bar.shows.map(c => c?.evaluate()));
      const visible = bars.map((_, b) => segShows[b]!.map(r => shownBy(barShows[b]) && shownBy(r)));
      const state = stackState(bars.map(bar => bar.compiled.map(c => c.evaluate())), visible, stack);
      const texts = stackTexts(state, visible, names, stack, format, ctx.locale);
      const layout = state.kind === 'ok' ? stackLayout(state.values, visible, stack, max) : undefined;
      key.forEach((li, s) => { li.hidden = !visible.some(row => row[s]); });
      // A bar with every segment hidden is hidden as a whole (#372).
      // Hidden when every segment is hidden, unless the bar's own show= failed (#374 review).
      const rowShown = visible.map((row, b) => row.some(Boolean) || barShows[b]?.kind === 'error');
      bars.forEach((bar, b) => {
        bar.li.hidden = !rowShown[b];
        bar.parts.forEach((el, s) => {
          el.hidden = !shownBy(segShows[b]![s]);
          const text = texts.parts[b]![s]!;
          if (el.textContent !== text) el.textContent = text;
        });
        if (bar.total) {
          const failed = state.kind === 'error' && state.bar === b;
          // A show= that failed keeps its item shown; the bar's text says so.
          const barShow = barShows[b];
          const segError = segShows[b]!.findIndex(r => r?.kind === 'error');
          const problem = failed ? undefined : barShow?.kind === 'error' ? `show: ${barShow.message}` : segError >= 0 ? `${names[segError]}: show: ${(segShows[b]![segError] as { message: string }).message}` : undefined;
          const message = problem ? `⚠ ${problem}` : texts.totals[b]!;
          if (bar.total.textContent !== message) bar.total.textContent = message;
          bar.total.classList.toggle('active-error', failed || !!problem);
          bar.total.classList.toggle('active-visually-hidden', !failed && !problem && barTextHidden(labels, true, message));
          // A total too large for a number has no text, and then no "; total" before it (#372).
          const prefix = bar.total.previousElementSibling as HTMLElement | null;
          if (prefix) prefix.hidden = state.kind === 'ok' && rowShown[b]! && !message;
        }
        if (bar.track) drawBar(bar.track, layout && !bar.li.hidden ? layout.bars[b]!.map(part => ({ ...part, color: bar.colors[part.segment]! })) : undefined, layout?.zero, direction, true);
      });
      showEmpty(!rowShown.some(Boolean));
    },
  }, segmentLabels);
}
