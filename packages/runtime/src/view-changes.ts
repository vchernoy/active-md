import { isHidden, type View } from './view.js';

/** Which views a change reaches: those that read a changed name, and those that became visible since the last look. */
export type ViewChanges = {
  /** The visible views to redraw, in page order. `initial`: nothing changed yet, so only the ones that became visible. */
  take(changed: ReadonlySet<string>, initial: boolean): View[];
};

const intersects = (a: ReadonlySet<string>, b: ReadonlySet<string>) => [...a].some(x => b.has(x));

/** `rendered`: the views that the page shows from its render. Any other view counts as new when it is first visible. */
export function createViewChanges(views: readonly View[], rendered: readonly View[]): ViewChanges {
  const wasVisible = new WeakMap<HTMLElement, boolean>(rendered.map(v => [v.el, !isHidden(v)]));
  return {
    take: (changed, initial) => {
      const reached: View[] = [];
      for (const v of views) {
        const visible = !isHidden(v);
        if (visible && (!wasVisible.get(v.el) || (!initial && intersects(v.deps, changed)))) reached.push(v);
        wasVisible.set(v.el, visible);
      }
      return reached;
    },
  };
}
