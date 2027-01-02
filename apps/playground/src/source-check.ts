import type { Changes } from './changes';
import type { ProblemList } from './problem-list';
import { renderFailureText, type Render } from './render';
import type { ShareOptions } from './share-options';

/** How long the author pauses before the text is checked. */
const PAUSE_MS = 250;

/** Looks for problems of the text in the editor. */
export type SourceCheck = {
  now(): Promise<void>;
  /** After the author pauses; each call starts the pause again. */
  soon(): void;
  /** No check after the pause. Whether the answer of a running one still counts is up to `turns`. */
  cancel(): void;
};

/** `editing` says whether the page shows the editor now; otherwise an answer is dropped. */
export function createSourceCheck({ source, editing, turns, render, problems, options }: {
  source: HTMLTextAreaElement; editing: () => boolean; turns: Changes; render: Render;
  problems: ProblemList; options: Pick<ShareOptions, 'offerQuiz'>;
}): SourceCheck {
  let pause: number | undefined;
  const now = async () => {
    const text = source.value;
    const sameTurn = turns.since();
    problems.checking();
    const result = await render(text);
    if (!sameTurn() || !editing() || source.value !== text || result.kind === 'cancelled') return;
    if (result.kind === 'ok') {
      problems.show(text, result.payload.messages);
      options.offerQuiz(result.payload.quiz);
    } else {
      problems.failed(renderFailureText(result.kind));
      options.offerQuiz(undefined);
    }
  };
  const cancel = () => clearTimeout(pause);
  return {
    now,
    soon() {
      cancel();
      problems.checking();
      pause = window.setTimeout(() => { void now(); }, PAUSE_MS);
    },
    cancel,
  };
}
