// @vitest-environment jsdom
import type { InputValue } from '@vchernoy/calc';
import { expect, it, vi } from 'vitest';
import { createChanges } from '../src/changes';
import type { Mode } from '../src/mode-switch';
import { linkNote, openDocument } from '../src/opening';
import { readAddress } from '../src/page-address';
import { encodeDocument, type SharedDocument } from '../src/share';
import { createStatusLine } from '../src/status-line';
import type { LivePage } from '../src/view-pane';

// jsdom's Blob has no stream(); share links compress through it.
const { Blob: NodeBlob } = await vi.importActual<typeof import('node:buffer')>('node:buffer');
vi.stubGlobal('Blob', NodeBlob);

function start(path: string, { saved = null as string | null, values = new Map<string, InputValue>(), quiz = undefined as unknown, failed = false } = {}) {
  const line = document.createElement('p');
  const source = document.createElement('textarea');
  const edits = createChanges();
  const log: unknown[] = [];
  let mode: Mode = 'edit';
  const page = { mounted: { session: { allInputValues: () => values } } } as unknown as LivePage;
  const during = { mode: () => {} };
  const opened = openDocument({
    address: readAddress(new URL(path, 'https://activemd.app') as unknown as Location), draft: { read: () => saved }, source, edits,
    mode: () => mode,
    setMode: async next => { log.push([next, source.value.slice(0, 20)]); mode = next; during.mode(); },
    takeLink: link => { log.push(link); if (link) source.value = link.text; },
    page: () => (failed || mode === 'edit' ? undefined : page), quiz: () => quiz, status: createStatusLine(line),
  });
  return { line, source, edits, log, during, opened, mode: (next: Mode) => { mode = next; } };
}
const DEMO = 'Demo edits stay in this tab. Your regular Playground draft is kept. Use Share link to keep a copy.';
const SHARED = 'Opened a shared document. Editing it replaces the document saved in this browser.';
const title = '# Compound interest\n'.slice(0, 20);

it('opens the draft for editing, and says nothing', async () => {
  const { line, source, log, opened } = start('/', { saved: '# Mine' });
  expect(source.value).toBe('# Mine'); // at once
  await opened;
  expect(log).toEqual([undefined, ['edit', '# Mine']]);
  expect(line.textContent).toBe('');
});

it('opens an empty draft as a draft', async () => {
  const { log, opened } = start('/?playground', { saved: '' });
  await opened;
  expect(log).toEqual([undefined, ['edit', '']]);
});

it('opens the default example as a page without a draft', async () => {
  const { line, log, opened } = start('/?playground');
  await opened;
  expect(log).toEqual([undefined, ['view', title]]);
  expect(line.textContent).toBe('');
});

it('opens its source for someone who wants to write, with a hint until the first edit', async () => {
  const { line, source, log, opened } = start('/?playground=edit');
  await opened;
  expect(log).toEqual([undefined, ['edit', title]]);
  expect(line.textContent).toMatch(/^This is an example to start from\./);
  source.dispatchEvent(new Event('input'));
  expect(line.textContent).toBe('');
  const draft = start('/?playground=edit', { saved: '# Mine' });
  await draft.opened;
  expect(draft.line.textContent).toBe('');
});

it('opens a named example as a page, and says that it is not saved', async () => {
  const { line, log, opened } = start('/?example=queue-recovery');
  await opened;
  expect(log).toEqual([undefined, ['view', '# Will our queue rec']]);
  expect(line.textContent).toBe(DEMO);
});

it('opens a shared document as a page in place of the draft', async () => {
  const { line, source, log, opened } = start('/' + await encodeDocument('# Theirs'), { saved: '# Mine' });
  expect(source.value).toBe('# Mine');
  await opened;
  expect(log).toEqual([{ text: '# Theirs' }, ['view', '# Theirs']]);
  expect(line.textContent).toBe(SHARED);
});

it('says what became of the values that a link carried, if there is a page', async () => {
  const hash = await encodeDocument('# Theirs', new Map([['x', 9], ['z', 99]]));
  const values = new Map([['x', 9], ['z', 1]]);
  for (const [path, options, text] of [
    ['/', { values }, `${SHARED} Skipped or normalized the sender's values for z.`],
    ['/?example=queue-recovery', { values }, `${DEMO} Skipped or normalized the sender's values for z.`],
    ['/', { values, failed: true }, SHARED],
  ] as const) {
    const { line, opened } = start(path + hash, options);
    await opened;
    expect(line.textContent).toBe(text);
  }
});

it.each([
  ['/#doc=!!!', '# Mine', 'That share link is damaged; showing your last document instead.', 'edit'],
  ['/?example=queue-recovery#doc=!!!', null, 'That share link is damaged; showing the demo example instead. Your regular Playground draft is kept.', 'view'],
  ['/?playground=edit#doc=!!!', null, 'That share link is damaged; showing your last document instead.', 'edit'],
])('explains a damaged link and opens without it: %s', async (path, saved, text, mode) => {
  const { line, log, opened } = start(path, { saved });
  await opened;
  expect(line.textContent).toBe(text);
  expect(log).toEqual([undefined, [mode, expect.any(String)]]);
});

it('leaves the page alone when the reader edits while the link is read', async () => {
  const { line, source, edits, log, opened } = start('/' + await encodeDocument('# Theirs'), { saved: '# Mine' });
  source.value = '# Newer';
  edits.add();
  await opened;
  expect([source.value, log, line.textContent]).toEqual(['# Newer', [], '']);
});

it('says nothing when the reader edits or switches while the document opens', async () => {
  const hash = await encodeDocument('# Theirs');
  for (const act of [(page: ReturnType<typeof start>) => page.edits.add(), (page: ReturnType<typeof start>) => page.mode('edit')]) {
    const page = start('/' + hash);
    page.during.mode = () => act(page);
    await page.opened;
    expect(page.line.textContent).toBe('');
  }
});

const values = new Map<string, InputValue>([['x', 1], ['list', [1, 2]]]);
const names = Array.from({ length: 6 }, (_, i) => `name${i}`.repeat(i ? 1 : 20));
it.each<[Omit<SharedDocument, 'text'>, boolean, string]>([
  [{}, true, ''],
  [{ inputs: new Map() }, false, ''],
  [{ inputs: new Map<string, InputValue>([['list', [1, 2]], ['x', 1]]) }, false, ' It opened with the sender\'s values; Reset values restores the authored defaults.'],
  [{ inputs: new Map<string, InputValue>([['list', [2, 1]], ['x', 1], ['gone', 3]]) }, false, ' Skipped or normalized the sender\'s values for list, gone.'],
  [{ inputs: new Map([['x', 1]]), skippedInputs: ['new'] }, false, ' Skipped or normalized the sender\'s values for new.'],
  [{ inputs: new Map(names.map(name => [name, 1])) }, false, ` Skipped or normalized the sender's values for ${names[0]!.slice(0, 48)}, name1, name2, name3, name4….`],
  [{ damagedInputs: true }, false, ' Its values are damaged, so it shows the authored defaults.'],
  [{ quiz: {} }, true, ' It shows the sender\'s quiz questions and answers; Reset values starts the quizzes fresh.'],
  [{ quiz: {} }, false, ' Its quiz answers could not be restored, so quizzes start fresh.'],
  [{ damagedQuiz: true }, true, ' Its quiz answers could not be restored, so quizzes start fresh.'],
  [{ damagedInputs: true, damagedQuiz: true }, false, ' Its values are damaged, so it shows the authored defaults. Its quiz answers could not be restored, so quizzes start fresh.'],
])('%#: tells what became of values and quiz progress', (link, quizStarted, note) => {
  expect(linkNote({ text: '', ...link }, values, quizStarted)).toBe(note);
});
