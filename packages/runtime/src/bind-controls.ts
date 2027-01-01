import type { InputValue, Session } from '@vchernoy/calc';
import { bindSelection } from './bind-selection.js';
import { selectionRestored } from './selection-values.js';
import type { ArrayControl, Control } from './control-kinds.js';
import type { ControlMessages } from './control-messages.js';
import type { ControlSync, ScalarSync } from './control-sync.js';
import { controlValue, differsFromDefault } from './control-values.js';
import type { DocumentControls } from './document-controls.js';
import { bindScalarControl, type BoundControl } from './bind-scalar-control.js';

export type ControlsContext = {
  session: Session;
  locale: string | undefined;
  messages: ControlMessages;
  scalars: ScalarSync;
  selections: ControlSync<ArrayControl>;
  /** The values the host started the page with, for the inputs it set. */
  initial: ReadonlyMap<string, InputValue>;
};

/** Submit edits until the model accepts one for each input; returns the inputs that got one. */
function adopt(edits: readonly BoundControl[]): Set<string> {
  const adopted = new Set<string>();
  for (const { name, apply } of edits) if (!adopted.has(name) && apply()) adopted.add(name);
  return adopted;
}

/**
 * Bind every control of the document, and adopt the values the browser restored in them (back/forward cache,
 * autofill), except in inputs the host set. `restored`: whether the model took any.
 */
export function bindControls(found: DocumentControls, { session, locale, messages, scalars, selections, initial }: ControlsContext): { restored: boolean; destroy(): void } {
  const { controls, arrayControls, textNames, textArrays } = found;
  const cleanups: (() => void)[] = [];
  const edits: (BoundControl & { input: Control })[] = [];
  // Each scalar control or choice group updates one declared input.
  for (const [name, inputs] of controls) for (const input of inputs) {
    const edit = bindScalarControl(input, name, { session, locale, messages, sync: scalars, text: textNames.has(name), initial: initial.get(name) });
    cleanups.push(edit.destroy);
    edits.push({ ...edit, input });
  }

  const restoredGroups: BoundControl[] = [];
  for (const [name, groups] of arrayControls) for (const group of groups) {
    // Differences from the rendered state are decided before anything is written: a browser-restored selection.
    const restored = selectionRestored(group);
    const edit = bindSelection(group, name, { session, messages, sync: selections, text: textArrays.has(name) });
    cleanups.push(edit.destroy);
    if (initial.has(name)) selections.show(name);
    else if (restored) restoredGroups.push(edit);
  }
  const adoptedGroups = adopt(restoredGroups);

  // A control counts as restored if its value differs from what was rendered, decided before anything is applied, so
  // values written by syncing (a slider rounded to its step, say) are never mistaken for restored ones. One restored
  // control per input wins.
  const empty = ({ name, input }: { name: string; input: Control }) => Number.isNaN(controlValue(input, textNames.has(name)));
  const adopted = adopt(edits.filter(edit => !initial.has(edit.name) && !empty(edit) && differsFromDefault(edit.input)));

  // Empty edits cannot adopt a model value or suppress a valid restored peer.
  // If no peer was accepted, retain the edit and explain the unchanged model.
  for (const edit of edits) if (!initial.has(edit.name) && !adopted.has(edit.name) && empty(edit)) edit.apply();

  return { restored: adopted.size > 0 || adoptedGroups.size > 0, destroy: () => { for (const c of cleanups) c(); } };
}
