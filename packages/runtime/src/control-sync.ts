import type { Session } from '@vchernoy/calc';
import { writeSelection } from './selection-values.js';
import type { ArrayControl, Control } from './control-kinds.js';
import type { ControlMessages } from './control-messages.js';
import { controlValue, writeControl } from './control-values.js';
import type { DocumentControls } from './document-controls.js';

/** Keeps all the controls of an input showing its accepted value. */
export type ControlSync<C> = {
  /** Show the value in every control of `name` but `except`, and clear their stale messages. */
  show(name: string, except?: C): void;
  /** The same after a change from anywhere: the control whose edit is being submitted keeps its text and caret. */
  changed(name: string): void;
  /** The same for every input. */
  showAll(): void;
  /** Submit an edit that `control` made. */
  submit(control: C, edit: () => string | undefined): string | undefined;
};

function createSync<C>(names: Iterable<string>, show: (name: string, except?: C) => void): ControlSync<C> {
  let editing: C | undefined;
  const all = [...names];
  return {
    show,
    changed: name => show(name, editing),
    showAll: () => { for (const name of all) show(name); },
    submit: (control, edit) => {
      editing = control;
      try { return edit(); }
      finally { editing = undefined; }
    },
  };
}

export type ScalarSync = ControlSync<Control> & {
  /** Drop the unfinished text composition in `control` before its value is replaced. */
  onReplace(control: Control, clear: () => void): void;
};

/**
 * After any accepted submission (even of the current value), show the input's value in every other control and
 * clear their stale errors. The control the reader is editing is never rewritten under the cursor. A slider
 * whose step can't represent the value shows the nearest position; the model and the readout keep the value.
 */
export function createScalarSync(session: Session, { controls, textNames }: DocumentControls, messages: ControlMessages): ScalarSync {
  const clearComposition = new Map<Control, () => void>();
  const sync = createSync<Control>(controls.keys(), (name, except) => {
    // Only inputs have controls. A computed array in the change set (#413) is never read here,
    // so reporting it doesn't evaluate it.
    if (!controls.get(name)?.length) return;
    const r = session.get(name);
    if (r?.kind !== 'value' && r?.kind !== 'string') return;
    for (const other of controls.get(name) ?? []) {
      if (other === except) continue;
      clearComposition.get(other)?.();
      if (controlValue(other, textNames.has(name)) !== r.value) writeControl(other, r.value);
      messages.clear(other);
    }
  });
  return { ...sync, onReplace: (control, clear) => { clearComposition.set(control, clear); } };
}

/** Show an array input's value in every peer, except the one being edited, and clear stale messages. */
export function createSelectionSync(session: Session, { arrayControls, textArrays }: DocumentControls, messages: ControlMessages): ControlSync<ArrayControl> {
  return createSync<ArrayControl>(arrayControls.keys(), (name, except) => {
    const groups = arrayControls.get(name);
    const value = groups && session.allInputValues().get(name);
    if (!groups || !Array.isArray(value)) return;
    for (const group of groups) {
      if (group !== except) writeSelection(group, value, textArrays.has(name));
      messages.empty(group);
    }
  });
}
