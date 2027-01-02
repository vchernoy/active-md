import { isHidden, type View } from './view.js';

/** The views whose text did not fit the page's budget, to try again when another view gives some of it back. */
export type TextRetries = {
  /** Look whether the text of a view that was just drawn fitted. */
  note(view: View): void;
  /** Redraw each waiting view once, but not those in `done`. Returns the views that read them, which are out of date now. */
  retry(done: readonly View[], redraw: (view: View) => void): ReadonlySet<View>;
};

const isBlocked = ({ el }: View): boolean => el.classList.contains('active-text-limit')
  || (el.dataset.activeChart === 'table' && !!el.querySelector('tbody .active-text-limit'))
  || (el.dataset.activeRowLabel !== undefined && !!el.querySelector('.active-bars-list .active-text-limit'));

/** `waiting` is the page's own set: its scopes share the budget, so one scope also tries the views of another again. */
export function createTextRetries(waiting: Set<View>): TextRetries {
  return {
    note: view => {
      if (isBlocked(view)) waiting.add(view);
      else waiting.delete(view);
    },
    retry: (done, redraw) => {
      const skip = new Set(done);
      const readers = new Set<View>();
      for (const view of waiting) {
        if (skip.has(view) || isHidden(view)) continue;
        redraw(view);
        for (const reader of view.readers ?? []) readers.add(reader);
      }
      return readers;
    },
  };
}
