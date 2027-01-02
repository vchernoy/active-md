import type { RenderMessage } from '@vchernoy/remark-active';
import type { enableSourceGutter } from './source-gutter';
import { revealSourceOffset, sourceOffset } from './source-navigation';

/** The problems of the text in the editor: the list below it with its title, and the marks beside its lines. */
export type ProblemList = {
  /** What was found belongs to another text, or is being looked for again. */
  checking(): void;
  /** These are the problems of this text. */
  show(text: string, messages: readonly RenderMessage[]): void;
  /** The text could not be checked. */
  failed(reason: string): void;
};

/** `jumped` is called after a click on a problem moved the caret there. */
export function createProblemList({ source, title, list, gutter, jumped }: {
  source: HTMLTextAreaElement; title: HTMLElement; list: HTMLElement;
  gutter: Pick<ReturnType<typeof enableSourceGutter>, 'clear' | 'messages'>; jumped: () => void;
}): ProblemList {
  const jump = (text: string, offset: number) => {
    // A delayed click or keyboard activation must not jump into a newer revision.
    if (source.value !== text) return;
    revealSourceOffset(source, offset);
    jumped();
  };
  return {
    checking() {
      title.textContent = 'Checking…';
      list.replaceChildren();
      gutter.clear();
    },
    show(text, messages) {
      gutter.messages(text, messages);
      list.replaceChildren(...messages.map(message => {
        const offset = sourceOffset(text, message.line, message.column);
        return problemItem(message, offset === undefined ? undefined : () => jump(text, offset));
      }));
      title.textContent = messages.length === 0 ? 'No problems' : messages.length === 1 ? '1 problem' : `${messages.length} problems`;
    },
    failed(reason) { title.textContent = reason; },
  };
}

/** A button that jumps to the problem, or plain text when it has no place in the source. */
function problemItem({ line, column, severity, message }: RenderMessage, jump: (() => void) | undefined): HTMLLIElement {
  const item = document.createElement('li');
  const text = `${line ? `Line ${line}${column ? `:${column}` : ''} — ` : ''}${message}`;
  const kind = severity === 'warning' ? 'Warning: ' : 'Error: ';
  const label = document.createElement(jump ? 'button' : 'span');
  label.className = severity;
  label.textContent = text;
  if (jump) {
    (label as HTMLButtonElement).type = 'button';
    label.setAttribute('aria-label', kind + text);
    label.addEventListener('click', jump);
  } else {
    const hidden = document.createElement('span');
    hidden.className = 'visually-hidden';
    hidden.textContent = kind;
    item.append(hidden);
  }
  item.append(label);
  return item;
}
