import { mount, type Mounted, type MountOptions } from '@vchernoy/active-runtime';
import type { QuizManifest } from '@vchernoy/remark-active';
import katex from 'katex';
import type { Changes } from './changes';
import type { HighlightOption } from './highlight-option';
import { startPageExtras } from './page-extras';
import { withoutSeeds } from './quiz-seeds';
import type { ReaderProgress } from './reader-progress';
import { MATH_OUTPUT, renderFailureText, type Render } from './render';
import type { SavedInputs } from './saved-inputs';
import type { ShareOptions } from './share-options';

/** The page that the reader uses now. */
export type LivePage = { readonly mounted: Mounted; readonly quiz: QuizManifest | undefined };

/** View: the text in the editor as a page that works. */
export type ViewPane = {
  /** Undefined while there is none: in Edit, while rendering, and after a failure. */
  page(): LivePage | undefined;
  /** Renders the text and mounts the page with the reader's values. Until then the last page stays visible, but inactive. */
  show(): Promise<void>;
  /** Ends the page, and keeps the reader's values and quiz progress for the next one. */
  leave(): void;
  /** Ends the page together with the reader's values and progress: they belong to its text. */
  discard(): void;
};

export function createViewPane({ source, doc, state, mathHint, pageButtons, locale, turns, render, highlight, progress, savedInputs, options }: {
  source: HTMLTextAreaElement;
  doc: HTMLElement;
  /** Says what the reader waits for, or why there is no page. */
  state: HTMLElement;
  mathHint: HTMLElement;
  /** They need a page that works. */
  pageButtons: readonly HTMLButtonElement[];
  locale: string;
  /** A render that began before the last of these changes doesn't count any more. Showing a page is such a change too. */
  turns: Changes;
  render: Render;
  highlight: Pick<HighlightOption, 'wanted'>;
  progress: ReaderProgress;
  savedInputs: Pick<SavedInputs, 'of' | 'save'>;
  options: Pick<ShareOptions, 'offerQuiz'>;
}): ViewPane {
  let live: LivePage | undefined;
  let stopExtras: (() => void) | undefined;

  function setActive(active: boolean): void {
    doc.inert = !active;
    for (const button of pageButtons) button.disabled = !active;
  }

  function end(): void {
    stopExtras?.();
    stopExtras = undefined;
    live?.mounted.destroy();
    live = undefined;
    setActive(false);
  }

  function keepAndEnd(): void {
    if (live) progress.keep(live.mounted);
    end();
  }

  function say(message: string): void {
    // Leave the last completed page visible but noninteractive. It belongs to an
    // earlier snapshot, so never let it masquerade as the current source or values.
    state.textContent = message && doc.childNodes.length
      ? message + ' Showing the last completed preview (inactive).' : message;
  }

  function fail(reason: string): void {
    say(reason);
    options.offerQuiz(undefined);
  }

  /** The Worker returns sanitized HTML and the quiz manifest, never the internal Program. */
  function start(text: string, html: string, quiz: QuizManifest | undefined, colorCode: boolean): void {
    // Values from this tab win; otherwise use accepted values saved for this exact source.
    const initialInputs = progress.inputs() ?? savedInputs.of(text);
    const quizState = quiz && progress.quiz() !== undefined ? { quizState: progress.quiz() } : {};
    const page = mountAside(html, {
      locale, output: MATH_OUTPUT, ...(initialInputs ? { initialInputs } : {}), ...(quiz ? { quiz } : {}), ...quizState, loadKatex: async () => katex,
    });
    if (!page) return fail(renderFailureText('render-error'));
    const { mounted, nodes } = page;
    doc.replaceChildren(...nodes);
    live = { mounted, quiz };
    progress.accept();
    setActive(true);
    say('');
    options.offerQuiz(quiz);
    // Remember accepted reader values only; the source keeps authored defaults.
    mounted.session.subscribe(() => savedInputs.save(text, withoutSeeds(mounted.session.allInputValues(), quiz)));
    stopExtras = startPageExtras(doc, mathHint, colorCode);
  }

  return {
    page: () => live,
    async show() {
      keepAndEnd();
      turns.add();
      const sameTurn = turns.since();
      const text = source.value;
      const colorCode = highlight.wanted();
      say('Rendering…');
      const result = await render(text, colorCode);
      if (!sameTurn() || source.value !== text || result.kind === 'cancelled') return;
      if (result.kind === 'ok') start(text, result.payload.html, result.payload.quiz, colorCode);
      else fail(renderFailureText(result.kind));
    },
    leave() {
      keepAndEnd();
      say('');
    },
    discard() {
      end();
      progress.forget();
    },
  };
}

/** Mounts outside the page, so a document that can't be mounted leaves the last one in place. */
function mountAside(html: string, options: MountOptions): { mounted: Mounted; nodes: NodeListOf<ChildNode> } | undefined {
  const staging = document.createElement('div');
  try {
    staging.innerHTML = html;
    return { mounted: mount(staging, options), nodes: staging.childNodes };
  } catch { return undefined; }
}
