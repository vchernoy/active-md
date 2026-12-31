import type { Format, Session } from '@vchernoy/calc';
import { NOTHING_SHOWN, type BarDirection } from '@vchernoy/remark-active/chart';

/** What every kind of bar chart reads from its figure. */
export type BarFigure = { fig: HTMLElement; format: Format; max: number | undefined; direction: BarDirection };

/** A bar or segment's show= (#364); a falsy value hides it. */
export const showOf = (session: Session, el: HTMLElement) => (el.dataset.activeShow !== undefined ? session.compile(el.dataset.activeShow, 'value') : undefined);

/** With show=, every bar may be hidden (#372): the list is hidden then, and the status says so. */
export function emptyBars(fig: HTMLElement): (empty: boolean) => void {
  const list = fig.querySelector<HTMLElement>('.active-bars-list');
  const status = fig.querySelector<HTMLElement>(':scope > .active-chart-status');
  return (empty: boolean) => {
    if (!status || !list) return;
    list.hidden = empty;
    status.hidden = !empty;
    status.textContent = empty ? NOTHING_SHOWN : '';
  };
}
