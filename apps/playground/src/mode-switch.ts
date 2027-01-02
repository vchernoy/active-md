/** Edit shows the source, View the page it makes. */
export type Mode = 'edit' | 'view';

/** Which of the two the page shows: the pressed button, the pane, and the buttons that only View has. */
export type ModeSwitch = {
  mode(): Mode;
  show(next: Mode): void;
};

export function createModeSwitch({ buttons, panes, viewOnly }: {
  buttons: Record<Mode, HTMLElement>; panes: Record<Mode, HTMLElement>; viewOnly: readonly HTMLElement[];
}): ModeSwitch {
  let mode: Mode = 'edit';
  return {
    mode: () => mode,
    show(next) {
      mode = next;
      for (const each of ['edit', 'view'] as const) {
        buttons[each].setAttribute('aria-pressed', String(each === next));
        panes[each].hidden = each !== next;
      }
      document.body.dataset.mode = next;
      for (const button of viewOnly) button.hidden = next !== 'view';
    },
  };
}

/** Ctrl or ⌘ and E. */
export const isModeShortcut = (e: KeyboardEvent): boolean =>
  (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'e';
