import { pageStepsUsed } from '@vchernoy/calc';
import { isHidden, type View } from './view.js';

/**
 * The views that the page's step limit (#661) stopped, with the part of the steps used before each. Another pass tries
 * a view again if it comes to it with more steps left.
 */
export type UnfinishedViews = {
  /** Draw a view, and remember it if the page's steps are used up after it. */
  draw(view: View): void;
  /**
   * Before a pass draws the `changed` views: try the unfinished live labels that name one of them. A chart is drawn
   * once, after its labels: a second drawing could run out of steps where the first did not.
   * Returns the views that the pass has nothing more to do for: the changed ones and these labels.
   */
  retryLabels(changed: readonly View[], redraw: (view: View) => void): ReadonlySet<View>;
  /** After it: try the others in page order, but not those in `done`. */
  retryRest(done: ReadonlySet<View>, redraw: (view: View) => void): void;
};

/** `views` in page order; `stopped`: the ones that the page's render may not have finished. */
export function createUnfinishedViews(views: readonly View[], stopped: readonly View[]): UnfinishedViews {
  // A render that ran out doesn't say where, so any number of steps is worth a try.
  const unfinished = new Map<View, number>(stopped.map(v => [v, Infinity]));
  const retry = (view: View, stoppedAt: number, done: ReadonlySet<View>, redraw: (view: View) => void): void => {
    if (pageStepsUsed() >= 1 || pageStepsUsed() >= stoppedAt || done.has(view) || isHidden(view)) return;
    redraw(view);
    for (const reader of view.readers ?? []) if (!done.has(reader) && !unfinished.has(reader)) unfinished.set(reader, Infinity);
  };
  return {
    draw: view => {
      const used = pageStepsUsed();
      view.update();
      if (pageStepsUsed() >= 1) unfinished.set(view, used);
      else unfinished.delete(view);
    },
    retryLabels: (changed, redraw) => {
      const done = new Set(changed);
      for (const [view, stoppedAt] of [...unfinished]) {
        if (!view.readers?.some(reader => done.has(reader))) continue;
        retry(view, stoppedAt, done, redraw);
        done.add(view);
      }
      return done;
    },
    retryRest: (done, redraw) => {
      if (!unfinished.size) return;
      for (const view of views) {
        const stoppedAt = unfinished.get(view);
        if (stoppedAt !== undefined) retry(view, stoppedAt, done, redraw);
      }
    },
  };
}
