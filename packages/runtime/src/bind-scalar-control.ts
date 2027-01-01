import type { InputValue, Session } from '@vchernoy/calc';
import { isRadioGroup, isSelect, type Control } from './control-kinds.js';
import { describeControl, editNotes, feedback, textEditFeedback, type ControlMessages } from './control-messages.js';
import type { ScalarSync } from './control-sync.js';
import { controlValue, outsideControl, writeControl } from './control-values.js';
import { inputWidth } from './input-width.js';
import { announceBox, closeBox, listenBox, openBox } from './number-box.js';
import { submitEdit } from './reader-edits.js';
import { listenTextEdit } from './text-edit.js';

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
  const cleanups: (() => void)[] = [];
  const { message, remove } = messages.add(input);
  const notes = editNotes(input);
  const undescribe = describeControl(input, [...notes.ids, message.id]);
  cleanups.push(() => { messages.clear(input); notes.restore(); undescribe(); remove(); });
  const box = field && openBox(field, locale);
  if (field && box) cleanups.push(() => closeBox(field));
  else if (field?.type === 'number') field.style.setProperty('--active-input-ch', String(inputWidth(field.min, field.max, field.defaultValue, field.step)));
  if (typeof initial === 'string' || typeof initial === 'number') writeControl(input, initial);

  /** Say why the value was refused, and roll back or keep what the reader entered. */
  const refuse = (problem: string, reader: boolean): void => {
    // A partial number (e.g. "2" on the way to 2027) may be outside a domain.
    // Keep the text for correction. Discrete controls can roll back immediately.
    if (reader && input.dataset.activeApply !== undefined &&
        (isSelect(input) || isRadioGroup(input) || input.type === 'range' || input.type === 'checkbox')) {
      sync.show(name);
      message.textContent = feedback(problem, 'No changes applied.');
      return;
    }
    if (isRadioGroup(input)) {
      sync.show(name);
      return;
    }
    if (text && input.type === 'text' && problem !== input.dataset.activeMessage)
      problem = textEditFeedback(input, name, problem);
    input.setCustomValidity(problem);
    input.setAttribute('aria-invalid', 'true');
    input.title = problem;
    message.textContent = feedback(problem, 'Results use the last accepted value.');
  };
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
      refuse(problem, reader);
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

  if (field && text) {
    const listener = listenTextEdit(field, () => apply(true));
    sync.onReplace(field, listener.clear);
    cleanups.push(listener.destroy);
  } else {
    const event = isSelect(input) || isRadioGroup(input) || input.type === 'checkbox' ? 'change' : 'input';
    const onEdit = () => { if (!input.disabled) apply(true); };
    input.addEventListener(event, onEdit);
    cleanups.push(() => input.removeEventListener(event, onEdit));
  }
  if (field && box) cleanups.push(listenBox(field, box, { accepted, submit: () => { apply(true); } }));
  return { name, apply, destroy: () => { for (const c of cleanups) c(); } };
}
