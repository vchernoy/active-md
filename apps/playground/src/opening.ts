import type { InputValue } from '@vchernoy/calc';
import type { Changes } from './changes';
import type { Draft } from './draft';
import type { Mode } from './mode-switch';
import type { PageAddress } from './page-address';
import type { LivePage } from './view-pane';
import { decodeShare, type SharedDocument } from './share';
import type { StatusLine } from './status-line';

/** Shows the document that the page opens with, in Edit or View, and says where it came from. */
export async function openDocument({ address, draft, source, edits, mode, setMode, takeLink, page, quiz, status }: {
  address: PageAddress; draft: Pick<Draft, 'read'>; source: HTMLTextAreaElement; edits: Changes;
  mode: () => Mode; setMode: (next: Mode) => Promise<void>;
  /** Puts a shared document in the editor; without one the text there is the reader's own. */
  takeLink: (link: SharedDocument | undefined) => void;
  page: () => LivePage | undefined;
  /** The progress in the quizzes of the page; undefined while every quiz is Not started. */
  quiz: () => unknown;
  status: StatusLine;
}): Promise<void> {
  // Show the saved document at once; a shared link (decoded asynchronously) replaces it below.
  const saved = draft.read();
  source.value = saved ?? address.example.text;
  const notEdited = edits.since();
  let link: SharedDocument | undefined;
  let damaged = false;
  try {
    link = await decodeShare(address.hash);
  } catch {
    damaged = true;
    status.say(address.named ? 'That share link is damaged; showing the demo example instead. Your regular Playground draft is kept.' : 'That share link is damaged; showing your last document instead.');
  }
  // If the reader typed or loaded the example meanwhile, their text wins (their edit already dropped the hash).
  if (!notEdited()) return;
  takeLink(link);
  // A shared link and a first visit (the example) open as a page, so newcomers see the
  // document working before its source; a document you saved in this browser opens for editing.
  const openingMode = link || (saved === null && !address.writing) ? 'view' : 'edit';
  await setMode(openingMode);
  if (!notEdited() || mode() !== openingMode || damaged) return;
  const live = page();
  // The runtime drops quiz state that doesn't fit the document; then every quiz is still Not started.
  const note = link && live ? linkNote(link, live.mounted.session.allInputValues(), quiz() !== undefined) : '';
  if (address.named) status.say(`Demo edits stay in this tab. Your regular Playground draft is kept. Use Share link to keep a copy.${note}`);
  else if (link) status.say(`Opened a shared document. Editing it replaces the document saved in this browser.${note}`);
  else if (address.writing && saved === null) {
    status.sayUntilEdit('This is an example to start from. Change it, or delete it and write your own. Your text is saved in this browser.', source);
  }
}

/** What became of the values and the quiz progress that a link carried. `values` are the page's own, `quizStarted` tells of its quizzes. */
export function linkNote(link: SharedDocument, values: ReadonlyMap<string, InputValue>, quizStarted: boolean): string {
  const changed = [...link.inputs ?? []].filter(([name, value]) => JSON.stringify(value) !== JSON.stringify(values.get(name)));
  const skipped = [...link.skippedInputs ?? [], ...changed.map(([name]) => name)];
  const names = skipped.slice(0, 5).map(name => name.slice(0, 48)).join(', ');
  const aboutValues = skipped.length ? ` Skipped or normalized the sender's values for ${names}${skipped.length > 5 ? '…' : ''}.`
    : link.inputs?.size ? ' It opened with the sender\'s values; Reset values restores the authored defaults.'
    : link.damagedInputs ? ' Its values are damaged, so it shows the authored defaults.' : '';
  const aboutQuiz = link.quiz !== undefined && quizStarted ? ' It shows the sender\'s quiz questions and answers; Reset values starts the quizzes fresh.'
    : link.quiz !== undefined || link.damagedQuiz ? ' Its quiz answers could not be restored, so quizzes start fresh.' : '';
  return aboutValues + aboutQuiz;
}
