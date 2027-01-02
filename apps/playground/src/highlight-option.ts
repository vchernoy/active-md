/**
 * "Highlight Python": a deliberate, tab-local opt-in for the author's own draft or bundled example.
 * This is not a resource sandbox for unknown shared documents, so for those it is off and can't be ticked.
 */
export type HighlightOption = {
  wanted(): boolean;
  /** Whether the page shows such a text now. */
  allow(own: boolean): void;
};

/** Off on every visit, whatever the browser restored. */
export function createHighlightOption(checkbox: HTMLInputElement, ownAtFirst: boolean): HighlightOption {
  checkbox.checked = false;
  checkbox.disabled = !ownAtFirst;
  return {
    wanted: () => checkbox.checked && !checkbox.disabled,
    allow(own) {
      if (!own) checkbox.checked = false;
      checkbox.disabled = !own;
    },
  };
}
