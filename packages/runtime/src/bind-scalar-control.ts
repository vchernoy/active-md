import type { InputValue, Session } from '@vchernoy/calc';
import { isRadioGroup, isSelect, type Control } from './control-kinds.js';
import { describeControl, editNotes, type ControlMessages } from './control-messages.js';
import type { ScalarSync } from './control-sync.js';
import { controlValue, outsideControl, writeControl } from './control-values.js';
import { listenEdits } from './edit-events.js';
import { inputWidth } from './input-width.js';
import { announceBox, closeBox, listenBox, openBox } from './number-box.js';
import { submitEdit } from './reader-edits.js';
import { showRefusal } from './refused-edit.js';

/** A control bound to its input. */
export type BoundControl = {
  name: string;
  /** Submit what the control shows; whether the model accepted it. */
  apply(reader?: boolean): boolean;
  destroy(): void;
};

export type ScalarControlContext = {
  session: Session;
  locale: string | undefined;
  messages: ControlMessages;
  sync: ScalarSync;
  /** Whether the input takes text. */
  text: boolean;
  /** The value the host started this input with, if any. */
  initial: InputValue | undefined;
};

/** Let one control edit its number or text input. */
export function bindScalarControl(input: Control, name: string, { session, locale, messages, sync, text, initial }: ScalarControlContext): BoundControl {
  const field = !isSelect(input) && !isRadioGroup(input) ? input : undefined;
  const { message, remove } = messages.add(input);
  const notes = editNotes(input);
  const undescribe = describeControl(input, [...notes.ids, message.id]);
  const box = field && openBox(field, locale);
  if (!box && field?.type === 'number') field.style.setProperty('--active-input-ch', String(inputWidth(field.min, field.max, field.defaultValue, field.step)));
  if (typeof initial === 'string' || typeof initial === 'number') writeControl(input, initial);

  const accepted = (): number | undefined => {
    const value = session.get(name);
    return value?.kind === 'value' ? value.value : undefined;
  };
  const apply = (reader = false): boolean => {
    const value = controlValue(input, text);
    const problem = sync.submit(input, () => Number.isNaN(value)
      ? (text ? 'choose an available option' : 'enter a number')
      : outsideControl(input, value) ?? submitEdit(session, input, name, value, reader));
    if (problem) {
      showRefusal(input, problem, reader, { name, text, sync, message });
      return false;
    }
    messages.clear(input);
    if (field && box) {
      const value = accepted();
      if (value !== undefined) announceBox(field, value, box);
    }
    // An explicit source field may override the proposed value, even on a no-op commit.
    // The sync preserves text/caret when the value already matches.
    sync.show(name, reader && input.dataset.activeApply !== undefined ? undefined : input);
    return true;
  };

  const edits = listenEdits(input, text, () => { apply(true); });
  if (edits.clear) sync.onReplace(input, edits.clear);
  const unlistenBox = field && box && listenBox(field, box, { accepted, submit: () => { apply(true); } });
  return {
    name, apply,
    destroy: () => {
      messages.clear(input);
      notes.restore();
      undescribe();
      remove();
      if (field && box) closeBox(field);
      edits.destroy();
      unlistenBox?.();
    },
  };
}
