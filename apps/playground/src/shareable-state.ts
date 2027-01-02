import type { InputValue } from '@vchernoy/calc';
import { mount, type Mounted } from '@vchernoy/active-runtime';
import type { QuizManifest } from '@vchernoy/remark-active';
import type { LivePage } from './view-pane';
import { withoutSeeds } from './quiz-seeds';
import type { ReaderProgress } from './reader-progress';
import { MATH_OUTPUT, type Render } from './render';
import type { SavedInputs } from './saved-inputs';

type Values = ReadonlyMap<string, InputValue>;

/** The reader's values and quiz progress as a share link may carry them: only what the document accepted. */
export type ShareableState = {
  /** What there is came with a link and no page has accepted it, so it is the sender's, not the reader's. */
  unaccepted(): boolean;
  /**
   * The reader's values for this text, without quiz seeds. Undefined when they can't be told: the text can't be
   * rendered, or `unchanged` says that it is another one by the time it is.
   */
  values(text: string, unchanged: () => boolean): Promise<Values | undefined>;
  /** Quiz progress: the live page's, else the one kept for the next View; none while every quiz is Not started. */
  quiz(): unknown;
};

export function createShareableState({ page, progress, savedInputs, render, locale }: {
  page: () => LivePage | undefined; progress: Pick<ReaderProgress, 'inputs' | 'quiz' | 'unaccepted'>;
  savedInputs: Pick<SavedInputs, 'of'>; render: Render; locale: string;
}): ShareableState {
  const shown = (): Values | undefined => {
    const live = page();
    return live && withoutSeeds(live.mounted.session.allInputValues(), live.quiz);
  };
  return {
    unaccepted: progress.unaccepted,
    async values(text, unchanged) {
      if (progress.unaccepted()) return undefined;
      const before = shown();
      if (before) return before;
      // Sharing directly from Edit validates saved values with the same renderer
      // and control domains as View, without parsing Markdown on the UI thread.
      const result = await render(text);
      if (!unchanged() || result.kind !== 'ok' || progress.unaccepted()) return undefined;
      const after = shown(); // a View may have started in the meantime
      if (after) return after;
      const { html, quiz } = result.payload;
      const kept = progress.inputs();
      return kept ? withoutSeeds(kept, quiz) : acceptedValues(html, quiz, savedInputs.of(text), locale);
    },
    quiz() {
      if (progress.unaccepted()) return undefined;
      const state = page()?.mounted.quizState() ?? progress.quiz();
      const groups = (state as { groups?: unknown } | undefined)?.groups;
      return Array.isArray(groups) && groups.some(group => (group as { status?: unknown }).status !== 'idle') ? state : undefined;
    },
  };
}

/** What a page that the reader never sees makes of the saved values. */
function acceptedValues(html: string, quiz: QuizManifest | undefined, saved: Values | undefined, locale: string): Values | undefined {
  const draft = document.createElement('template');
  draft.innerHTML = html;
  const root = draft.content.querySelector<HTMLElement>('.active-doc');
  if (!root) return undefined;
  let preview: Mounted | undefined;
  try {
    preview = mount(root, { locale, output: MATH_OUTPUT, ...(saved ? { initialInputs: saved } : {}), ...(quiz ? { quiz } : {}) });
    return withoutSeeds(preview.session.allInputValues(), quiz);
  } catch { return undefined; }
  finally { preview?.destroy(); }
}
