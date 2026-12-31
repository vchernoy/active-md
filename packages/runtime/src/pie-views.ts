import { parseFormat, type Format } from '@vchernoy/calc';
import { PIE_LABELS, pieState, pieTexts, shownBy, type PieLabels } from '@vchernoy/remark-active/chart';
import { drawPie } from './drawing.js';
import { SHOWS_MISSING, type View, type ViewContext } from './view.js';

/** Pie charts (#143): <figure data-active-chart="pie"> with <li data-active-slice="expr"> legend items. */
export function pieViews(ctx: ViewContext): View[] {
  const { session, all } = ctx;
  const views: View[] = [];
  for (const fig of all<HTMLElement>('figure[data-active-chart="pie"]')) {
    const items = [...fig.querySelectorAll<HTMLElement>('li[data-active-slice]')];
    const compiled = items.map(li => session.compile(li.dataset.activeSlice ?? '', 'value', undefined, SHOWS_MISSING));
    const rawLabels = fig.dataset.activePieLabels as PieLabels | undefined;
    const labels: PieLabels = rawLabels && PIE_LABELS.includes(rawLabels) ? rawLabels : 'percent';
    // The percentage format (#151); HTML rendered before 0.16 carries data-active-pie-digits instead.
    const rawShare = parseFormat(fig.dataset.activePieShare);
    const rawDigits = Number(fig.dataset.activePieDigits ?? 0);
    const share: Format = typeof rawShare !== 'string' && rawShare.kind === 'percent' && fig.dataset.activePieShare
      ? rawShare
      : { kind: 'percent', digits: Number.isInteger(rawDigits) && rawDigits >= 0 && rawDigits <= 15 ? rawDigits : 0 };
    const parsed = parseFormat(fig.dataset.activeFormat);
    const format: Format = typeof parsed === 'string' ? { kind: 'auto' } : parsed;
    const colors = (fig.dataset.activePieColors ?? '').split(',').map(Number);
    const box = fig.querySelector<HTMLElement>('.active-pie-graphic');
    const status = fig.querySelector<HTMLElement>('.active-chart-status');
    // show= (#364): a falsy value leaves the slice out of the pie, the legend and the text.
    const shows = items.map(li => (li.dataset.activeShow !== undefined ? session.compile(li.dataset.activeShow, 'value') : undefined));
    views.push({
      el: fig, deps: new Set([...compiled, ...shows].flatMap(c => (c ? [...c.deps] : []))),
      update: () => {
        const showResults = shows.map(c => c?.evaluate());
        const visible = showResults.map(shownBy);
        const state = pieState(compiled.map(c => c.evaluate()), visible);
        const text = pieTexts(state, items.length, labels, share, format, ctx.locale, visible);
        items.forEach((li, i) => {
          li.hidden = !visible[i];
          const share = li.querySelector<HTMLElement>('.active-chart-share');
          if (!share) return;
          const failed = state.kind === 'error' && state.index === i;
          const r = showResults[i];
          const message = !failed && r?.kind === 'error' ? `⚠ show: ${r.message}` : text.texts[i]!;
          if (share.textContent !== message) share.textContent = message;
          share.classList.toggle('active-error', failed || (r?.kind === 'error'));
        });
        if (status) { status.hidden = !text.status; status.textContent = text.status; }
        if (box) drawPie(box, state.kind === 'ok' ? state.shares : [], colors);
      },
    });
  }
  return views;
}
