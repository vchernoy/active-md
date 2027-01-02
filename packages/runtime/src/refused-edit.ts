import { isRadioGroup, isSelect, type Control } from './control-kinds.js';
import { feedback, textEditFeedback } from './control-messages.js';
import type { ScalarSync } from './control-sync.js';

export type RefusalContext = {
  /** The control's input, and whether it takes text. */
  name: string;
  text: boolean;
  sync: Pick<ScalarSync, 'show'>;
  /** The control's message. */
  message: HTMLElement;
};

/** Say why the control's value was refused, and roll it back or keep what the reader entered. */
export function showRefusal(input: Control, problem: string, reader: boolean, { name, text, sync, message }: RefusalContext): void {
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
  const reason = text && input.type === 'text' && problem !== input.dataset.activeMessage
    ? textEditFeedback(input, name, problem) : problem;
  input.setCustomValidity(reason);
  input.setAttribute('aria-invalid', 'true');
  input.title = reason;
  message.textContent = feedback(reason, 'Results use the last accepted value.');
}
