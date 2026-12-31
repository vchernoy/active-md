import type { Session } from '@vchernoy/calc';
import { selectedValues } from './selection-values.js';
import type { ArrayControl } from './control-kinds.js';
import { describeControl, feedback, type ControlMessages } from './control-messages.js';
import type { ControlSync } from './control-sync.js';
import { submitEdit } from './reader-edits.js';
import type { BoundControl } from './bind-scalar-control.js';

export type SelectionContext = {
  session: Session;
  messages: ControlMessages;
  sync: ControlSync<ArrayControl>;
  /** Whether the array's members are text. */
  text: boolean;
};

/** Let a checkbox group or a multiple select edit its array input: it sets the whole selection; its binding sorts and checks it. */
export function bindSelection(group: ArrayControl, name: string, { session, messages, sync, text }: SelectionContext): BoundControl {
  const { message, remove } = messages.add(group);
  const undescribe = describeControl(group, [message.id]);
  const apply = (reader = false): boolean => {
    const problem = sync.submit(group, () => submitEdit(session, group, name, selectedValues(group, text), reader));
    if (problem) {
      // The controls go back to the accepted value, and the reason is announced.
      sync.show(name);
      message.textContent = feedback(problem, 'Results use the last accepted choice.');
      return false;
    }
    sync.show(name, reader && group.dataset.activeApply !== undefined ? undefined : group);
    return true;
  };
  const onEdit = () => { if (!group.disabled) apply(true); };
  group.addEventListener('change', onEdit);
  return {
    name, apply,
    destroy: () => {
      group.removeEventListener('change', onEdit);
      undescribe();
      remove();
    },
  };
}
