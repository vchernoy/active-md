import type { Session } from '@vchernoy/calc';
import { feedback, problemMessage } from './control-messages.js';
import { actionGuard } from './reader-edits.js';

export type ActionButtons = {
  /** Empty the messages of refused actions: a rejection describes the snapshot before the latest change. */
  clearRejected(): void;
  destroy(): void;
};

/** Let the document's action buttons apply their changes to the session. */
export function bindActionButtons(doc: HTMLElement, session: Session): ActionButtons {
  const cleanups: (() => void)[] = [];
  const rejectedButtons = new Set<HTMLElement>();
  for (const button of doc.querySelectorAll<HTMLButtonElement>('button[type=button][data-active-apply]')) {
    const message = problemMessage(button);
    const describedBy = button.getAttribute('aria-describedby');
    button.setAttribute('aria-describedby', [describedBy, message.id].filter(Boolean).join(' '));
    const click = (): void => {
      if (button.disabled) return;
      const problem = session.apply(button.dataset.activeApply, undefined, undefined, actionGuard(button));
      message.textContent = problem ? feedback(problem, 'No changes applied.') : '';
      if (problem) rejectedButtons.add(message);
      else rejectedButtons.delete(message);
    };
    button.disabled = false;
    button.addEventListener('click', click);
    cleanups.push(() => {
      button.disabled = true;
      button.removeEventListener('click', click);
      if (describedBy === null) button.removeAttribute('aria-describedby');
      else button.setAttribute('aria-describedby', describedBy);
      message.remove();
    });
  }
  return {
    clearRejected: () => {
      for (const message of rejectedButtons) message.textContent = '';
      rejectedButtons.clear();
    },
    destroy: () => { for (const c of cleanups) c(); },
  };
}
