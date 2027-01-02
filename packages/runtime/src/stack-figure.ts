import type { CompiledExpression, CompiledMissingExpression, Session } from '@vchernoy/calc';
import { sliceColor } from '@vchernoy/remark-active/chart';
import { showOf } from './bar-figure.js';
import { SHOWS_MISSING } from './view.js';

/** One <span data-active-segment="expr"> part of a stacked bar. */
export type StackSegment = { el: HTMLElement; value: CompiledMissingExpression; show: CompiledExpression | undefined; color: number };

/** One bar: its row in the list, what the row shows, and the expressions behind it. */
export type StackBar = { li: HTMLElement; track: HTMLElement | null; total: HTMLElement | null; show: CompiledExpression | undefined; segments: StackSegment[] };

/** The elements and expressions of a stacked chart. Every bar has one segment for each item of the key. */
export type StackFigure = { bars: StackBar[]; key: HTMLElement[]; deps: string[] };

/** Find them in a rendered figure; undefined when its bars don't fit its key. */
export function readStackFigure(session: Session, fig: HTMLElement): StackFigure | undefined {
  const rows = [...(fig.querySelector<HTMLElement>('.active-bars-list')?.children ?? [])].filter((el): el is HTMLElement => el.tagName === 'LI');
  const bars = rows.map((li): StackBar => {
    const parts = [...li.querySelectorAll<HTMLElement>('[data-active-segment]')];
    // Compiling can take some of the page's steps, so its order is fixed: the bar's show=, the values, their show=.
    const show = showOf(session, li);
    const values = parts.map(el => session.compile(el.dataset.activeSegment ?? '', 'value', undefined, SHOWS_MISSING));
    const shows = parts.map(el => showOf(session, el));
    return {
      li, show, track: li.querySelector<HTMLElement>('.active-bar-track'), total: li.querySelector<HTMLElement>('.active-chart-share'),
      segments: parts.map((el, s) => ({ el, value: values[s]!, show: shows[s], color: sliceColor(s, Number(el.dataset.activeColor)) })),
    };
  });
  const key = [...fig.querySelectorAll<HTMLElement>('.active-bars-key > li')];
  if (!bars.every(bar => bar.segments.length === key.length)) return undefined;
  const compiled = bars.flatMap(({ show, segments }) => [show, ...segments.map(s => s.value), ...segments.map(s => s.show)]);
  return { bars, key, deps: compiled.flatMap(c => (c ? [...c.deps] : [])) };
}
