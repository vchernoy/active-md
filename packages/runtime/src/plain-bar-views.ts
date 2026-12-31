import { BAR_LABELS, barState, barTextHidden, barTexts, shownBarLayout, shownBy, sliceColor, type BarLabels } from '@vchernoy/remark-active/chart';
import { emptyBars, showOf, type BarFigure } from './bar-figure.js';
import { drawBar } from './drawing.js';
import { SHOWS_MISSING, type View, type ViewContext } from './view.js';

/** Bars written one by one (#160): <li data-active-bar="expr"> rows. */
export function plainBarView(ctx: ViewContext, { fig, format, max, direction }: BarFigure): View {
  const { session } = ctx;
  const showEmpty = emptyBars(fig);
  const rows = [...fig.querySelectorAll<HTMLElement>('li[data-active-bar]')];
  const compiled = rows.map(li => session.compile(li.dataset.activeBar ?? '', 'value', undefined, SHOWS_MISSING));
  const shows = rows.map(li => showOf(session, li));
  const rawLabels = fig.dataset.activeBarLabels as BarLabels | undefined;
  const labels: BarLabels = rawLabels && BAR_LABELS.includes(rawLabels) ? rawLabels : 'value';
  const colors = rows.map(li => sliceColor(0, Number(li.dataset.activeBarColor)));
  return {
    el: fig, deps: new Set([...compiled, ...shows].flatMap(c => (c ? [...c.deps] : []))),
    update: () => {
      const showResults = shows.map(c => c?.evaluate());
      const visible = showResults.map(shownBy);
      const state = barState(compiled.map(c => c.evaluate()), visible);
      const texts = barTexts(state, rows.length, format, ctx.locale, visible);
      const layout = state.kind === 'ok' ? shownBarLayout(state.values, max, visible) : undefined;
      rows.forEach((li, i) => {
        li.hidden = !visible[i];
        const value = li.querySelector<HTMLElement>('.active-chart-share');
        if (value) {
          const failed = state.kind === 'error' && state.index === i;
          // A show= that failed keeps the bar shown; its text says so.
          const r = showResults[i];
          const problem = !failed && r?.kind === 'error';
          const message = problem ? `⚠ show: ${r.message}` : texts[i]!;
          if (value.textContent !== message) value.textContent = message;
          value.classList.toggle('active-error', failed || problem);
          // labels=none hides the value from sight, not from screen readers; an error or a missing number stays visible.
          value.classList.toggle('active-visually-hidden', !failed && !problem && barTextHidden(labels, false, message));
        }
        const track = li.querySelector<HTMLElement>('.active-bar-track');
        const bar = layout?.bars[i];
        if (track) drawBar(track, bar ? [{ ...bar, color: colors[i]! }] : undefined, layout?.zero, direction);
      });
      showEmpty(!visible.some(Boolean));
    },
  };
}
