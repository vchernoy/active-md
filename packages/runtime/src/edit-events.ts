import { isRadioGroup, isSelect, type Control } from './control-kinds.js';
import { listenTextEdit } from './text-edit.js';

/** The listeners for the reader's edits in one control. */
export type EditEvents = {
  /** Only for typed text: forget an unfinished composition, because the value is about to be replaced. */
  clear?: () => void;
  destroy(): void;
};

/** Call `submit` for each edit that the reader makes while the control is enabled. `text`: its input takes text. */
export function listenEdits(input: Control, text: boolean, submit: () => void): EditEvents {
  if (text && !isSelect(input) && !isRadioGroup(input)) return listenTextEdit(input, submit);
  const event = isSelect(input) || isRadioGroup(input) || input.type === 'checkbox' ? 'change' : 'input';
  const onEdit = () => { if (!input.disabled) submit(); };
  input.addEventListener(event, onEdit);
  return { destroy: () => input.removeEventListener(event, onEdit) };
}
