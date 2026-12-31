import type { Control } from './control-kinds.js';

let nextProblemId = 0;

/** An empty live region below a control or a button, for the reason a change was refused. */
export function problemMessage(input: Control | HTMLButtonElement): HTMLElement {
  const message = input.ownerDocument.createElement('span');
  do { message.id = `active-input-problem-${++nextProblemId}`; }
  while (input.ownerDocument.getElementById(message.id));
  message.className = 'active-input-problem';
  message.setAttribute('aria-live', 'polite');
  message.setAttribute('aria-atomic', 'true');
  (input.closest('label') ?? input).insertAdjacentElement('afterend', message);
  return message;
}

/** What a refused change says: the reason, then what the page did about it. */
export const feedback = (problem: string, note: string) => problem + (/[.!?…]$/.test(problem) ? ' ' : '. ') + note;

/** Add these ids to what describes the control. The cleanup takes only them out again. */
export function describeControl(control: Control, ids: readonly string[]): () => void {
  const describedBy = control.getAttribute('aria-describedby');
  control.setAttribute('aria-describedby', [describedBy, ...ids].filter(Boolean).join(' '));
  return () => {
    const rest = (control.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(id => id && !ids.includes(id));
    if (rest.length) control.setAttribute('aria-describedby', rest.join(' '));
    else control.removeAttribute('aria-describedby');
  };
}

/**
 * aria-describedby supersedes the static aria-description. Return the ids of the visible units
 * and hint, to include them alongside the live error, with unique IDs even for repeated SSR fragments.
 */
export function editNotes(input: Control): { ids: string[]; restore(): void } {
  const descriptions = input.hasAttribute('aria-description')
    ? Array.from(input.closest('label')?.querySelectorAll<HTMLElement>(':scope > :is(.active-edit-prefix, .active-edit-suffix, .active-edit-help)') ?? [])
    : [];
  const generated = descriptions.filter(el => !el.id);
  for (const el of generated) {
    let id: string;
    do { id = `active-edit-note-${++nextProblemId}`; } while (input.ownerDocument.getElementById(id));
    el.id = id;
  }
  return { ids: descriptions.map(el => el.id), restore: () => { for (const el of generated) el.removeAttribute('id'); } };
}

/** The messages of a page's controls. */
export type ControlMessages = {
  /** Give the control a message; the cleanup removes it. */
  add(control: Control): { message: HTMLElement; remove(): void };
  /** Empty the control's message. */
  empty(control: Control): void;
  /** The control's value is accepted: also take back what marks it as invalid. */
  clear(control: Control): void;
};

export function createControlMessages(): ControlMessages {
  const problems = new Map<Control, HTMLElement>();
  const empty = (control: Control): void => {
    const message = problems.get(control);
    if (message) message.textContent = '';
  };
  return {
    add: control => {
      const message = problemMessage(control);
      problems.set(control, message);
      return { message, remove: () => { message.remove(); problems.delete(control); } };
    },
    empty,
    clear: control => {
      control.setCustomValidity('');
      control.removeAttribute('aria-invalid');
      control.removeAttribute('title');
      empty(control);
    },
  };
}

/** Translate only a direct text constraint diagnostic. An action can instead fail on another field. */
export function textEditFeedback(input: HTMLElement, name: string, problem: string): string {
  const prefix = `"${name}" `;
  if (!problem.startsWith(prefix)) return problem;
  const reason = problem.slice(prefix.length);
  const size = /^has string length \d+, expected (\d+)\.\.(\d+)$/.exec(reason);
  const label = input.getAttribute('aria-label') || name;
  if (size) {
    const [, min, max] = size;
    const count = min === max ? min : min === '0' ? `up to ${max}` : `${min} to ${max}`;
    return `${label} needs ${count} ${max === '1' ? 'character' : 'characters'}`;
  }
  return reason === 'takes a valid string of up to 4096 UTF-8 bytes'
    ? `${label} needs valid text of up to 4096 UTF-8 bytes` : problem;
}
