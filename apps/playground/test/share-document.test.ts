import type { InputValue } from '@vchernoy/calc';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createChanges } from '../src/changes';
import { decodeShare, MAX_DOCUMENT_BYTES } from '../src/share';
import { shareDocument } from '../src/share-document';

const CHANGED = 'The text or sharing options changed while making the link; press Share link again.';
const progress = { version: 1, groups: [{ status: 'started' }] };
const copied: string[] = [];
beforeEach(() => {
  copied.length = 0;
  vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => { copied.push(text); } } });
});
afterEach(() => { vi.unstubAllGlobals(); });

function start({ text = '# Text', values = false, quiz = false } = {}) {
  const source = { value: text } as HTMLTextAreaElement;
  const edits = createChanges();
  const chosen = { values, quiz };
  const state = {
    unaccepted: () => false,
    values: vi.fn(async (_text: string, _unchanged: () => boolean): Promise<ReadonlyMap<string, InputValue> | undefined> => new Map([['x', 1]])),
    quiz: vi.fn((): unknown => progress),
  };
  const shown: string[] = [], said: string[] = [];
  const share = () => shareDocument({ source, edits, options: { chosen: () => ({ ...chosen }) }, state, locale: 'en-US',
    showLink: hash => { shown.push(hash); return 'https://activemd.app/' + hash; }, say: text => { said.push(text); } });
  return { source, edits, chosen, state, shown, said, share };
}

it('shares the text alone unless more was asked for', async () => {
  const { state, shown, said, share } = start();
  await share();
  expect(await decodeShare(shown[0]!)).toEqual({ text: '# Text' });
  const url = 'https://activemd.app/' + shown[0]!;
  expect(copied).toEqual([url]);
  expect(said).toEqual([`Link copied (${url.length} characters). It opens with authored defaults; tick Include my values to send yours.`]);
  expect(state.values).not.toHaveBeenCalled();
  expect(state.quiz).not.toHaveBeenCalled();
});

it('adds the values and the quiz progress that were asked for', async () => {
  const { shown, said, share } = start({ values: true, quiz: true });
  await share();
  expect(await decodeShare(shown[0]!)).toEqual({ text: '# Text', inputs: new Map([['x', 1]]), quiz: progress });
  expect(said).toEqual([expect.stringMatching(/characters\)\. It includes your current values and your quiz questions and answers\.$/)]);
});

it('leaves the link in the address bar when it can not be copied', async () => {
  vi.stubGlobal('navigator', {});
  const { shown, said, share } = start();
  await share();
  expect(shown).toHaveLength(1);
  expect(said).toEqual(['Link is in the address bar; copy it from there. It opens with authored defaults; tick Include my values to send yours.']);
});

it('refuses to pass on what a sender shared and this page has not accepted', async () => {
  for (const asked of [{ values: true }, { quiz: true }]) {
    const { state, shown, said, share } = start(asked);
    state.unaccepted = () => true;
    await share();
    expect(shown).toEqual([]);
    expect(said).toEqual(['Open View successfully before including the sender’s values or quiz answers. Untick the sharing options to share the source only.']);
  }
  const { state, shown, share } = start();
  state.unaccepted = () => true;
  await share();
  expect(shown).toHaveLength(1);
});

it('makes no link without the values that were asked for', async () => {
  const { state, shown, said, share } = start({ values: true });
  state.values.mockResolvedValue(undefined);
  await share();
  expect(shown).toEqual([]);
  expect(said).toEqual(['Could not render current values for this link. Try again, or untick Include my values to share the source.']);
});

const changes: [string, (page: ReturnType<typeof start>) => void][] = [
  ['the text was edited', ({ edits }) => edits.add()],
  ['the text is another one', ({ source }) => { source.value = 'other'; }],
  ['values are not wanted any more', ({ chosen }) => { chosen.values = false; }],
  ['quiz answers are wanted now', ({ chosen }) => { chosen.quiz = true; }],
];
it.each(changes)('makes no link when %s while the values are read', async (_, change) => {
  const page = start({ values: true });
  page.state.values.mockImplementation(async (_text, unchanged) => {
    expect(unchanged()).toBe(true);
    change(page);
    return unchanged() ? new Map() : undefined;
  });
  await page.share();
  expect(page.shown).toEqual([]);
  expect(page.said).toEqual([CHANGED]);
});

it.each(changes)('makes no link when %s while the link is made', async (_, change) => {
  const page = start({ values: true });
  const making = page.share();
  await page.state.values.mock.results[0]!.value;
  change(page);
  await making;
  expect(page.shown).toEqual([]);
  expect(copied).toEqual([]);
  expect(page.said).toEqual([CHANGED]);
});

it('reads the quiz progress at the click', async () => {
  const { state, shown, share } = start({ values: true, quiz: true });
  const making = share();
  state.quiz.mockReturnValue(undefined);
  await making;
  expect((await decodeShare(shown[0]!))?.quiz).toEqual(progress);
});

it('says what is too much for a link', async () => {
  const large = start({ text: 'x'.repeat(MAX_DOCUMENT_BYTES + 1) });
  await large.share();
  expect(large.said).toEqual(['This document is too large for a link (1,000,001 bytes; the limit is 1,000,000).']);
  const many = start({ values: true });
  many.state.values.mockResolvedValue(new Map(Array.from({ length: 1001 }, (_, i) => ['v' + i, i])));
  await many.share();
  expect(many.said).toEqual(['This document has too many values to include in a link (1,001); untick Include my values to share it with authored defaults.']);
  expect([...large.shown, ...many.shown, ...copied]).toEqual([]);
});

it('says so when the browser can not make links', async () => {
  vi.stubGlobal('CompressionStream', undefined);
  const { said, share } = start();
  await share();
  expect(said).toEqual(['This browser can\'t make share links.']);
});
