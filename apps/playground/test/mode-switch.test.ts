// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createModeSwitch, isModeShortcut } from '../src/mode-switch';

it('shows one pane, presses its button, and has some buttons only in View', () => {
  const element = () => document.createElement('div');
  const editButton = element(), viewButton = element(), edit = element(), view = element(), reset = element();
  const modes = createModeSwitch({ buttons: { edit: editButton, view: viewButton }, panes: { edit, view }, viewOnly: [reset] });
  const shown = () => [modes.mode(), document.body.dataset.mode, edit.hidden, view.hidden, reset.hidden, editButton.getAttribute('aria-pressed'), viewButton.getAttribute('aria-pressed')];
  expect(modes.mode()).toBe('edit');
  expect(document.body.dataset.mode).toBeUndefined(); // nothing is shown before the first choice
  modes.show('view');
  expect(shown()).toEqual(['view', 'view', true, false, false, 'false', 'true']);
  modes.show('edit');
  expect(shown()).toEqual(['edit', 'edit', false, true, true, 'true', 'false']);
});

it('knows the shortcut: Ctrl or ⌘ and E, and nothing more', () => {
  const key = (init: KeyboardEventInit) => isModeShortcut(new KeyboardEvent('keydown', { key: 'e', ...init }));
  expect([key({ ctrlKey: true }), key({ metaKey: true }), key({ ctrlKey: true, key: 'E' })]).toEqual([true, true, true]);
  expect([key({}), key({ ctrlKey: true, altKey: true }), key({ metaKey: true, shiftKey: true }), key({ ctrlKey: true, key: 'x' })]).toEqual([false, false, false, false]);
});
