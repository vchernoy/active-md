import type { View } from './view.js';

type Labels = readonly (Element | null | undefined)[];

/** The live values (#240) inside chart labels: the value views update their text, and a view that reads it follows them. */
export type LiveLabels = {
  /** The names read by the live values in these labels. */
  deps(labels: Labels): string[];
  /** Make `view` a reader of the live values in these labels, so it is drawn again after them. */
  follow(view: View, labels: Labels): View;
};

export function createLiveLabels(values: readonly View[]): LiveLabels {
  const valueViews = new Map<Element, View>(values.map(view => [view.el, view]));
  const liveValues = (els: Labels): View[] => els.flatMap(el => (el ? [...el.querySelectorAll('[data-active-value]')] : []))
    .flatMap(el => valueViews.get(el) ?? []);
  return {
    deps: labels => liveValues(labels).flatMap(v => [...v.deps]),
    follow: (view, labels) => {
      for (const v of liveValues(labels)) (v.readers ??= []).push(view);
      return view;
    },
  };
}
