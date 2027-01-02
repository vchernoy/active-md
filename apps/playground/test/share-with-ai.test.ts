// @vitest-environment jsdom
import { mount } from '@vchernoy/active-runtime';
import { renderActive } from '@vchernoy/remark-active';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { shareWithAI } from '../src/share-with-ai';
import type { LivePage } from '../src/view-pane';

const writeText = vi.fn(async (_: string) => {});
beforeEach(() => {
  writeText.mockClear();
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
});
afterEach(() => { vi.unstubAllGlobals(); });

function start(markdown: string) {
  const { html, quiz } = renderActive(markdown, { locale: 'en-US', quizManifest: true });
  const doc = document.createElement('article');
  doc.innerHTML = html;
  const page: LivePage = { mounted: mount(doc, { ...(quiz ? { quiz } : {}) }), quiz };
  const fallback = document.createElement('dialog');
  fallback.append(document.createElement('textarea'));
  document.body.replaceChildren(fallback);
  const said: string[] = [];
  return { doc, page, fallback, said, share: (live: LivePage | undefined = page) => shareWithAI(doc, live, { fallback, locale: 'en-US', say: text => { said.push(text); } }) };
}
const text = '# Loan\n\n```calc\ninput x = 2\n```\n\n:value[x * 1000]';

it('copies what the page shows in the same moment, and says so', async () => {
  const { said, share } = start(text);
  share();
  expect(writeText.mock.calls).toEqual([['Loan\n\nInputs\nx = 2\n\nValues\nx * 1000 = 2,000\n']]);
  expect(said).toEqual([]);
  await vi.waitFor(() => expect(said).toEqual(['Copied. Paste it into your AI chat.']));
});

it('shows the text when it can not be copied', async () => {
  const { fallback, said, share } = start(text);
  writeText.mockRejectedValueOnce(new Error('denied'));
  share();
  await vi.waitFor(() => expect(fallback.open).toBe(true));
  expect(fallback.querySelector('textarea')!.value).toContain('x * 1000 = 2,000');
  expect(said).toEqual([]);
});

it('copies nothing without a page or for a document without anything live', () => {
  const { doc, said, share } = start('# Notes');
  share();
  expect(said).toEqual(['This document has no inputs or live values to copy.']);
  shareWithAI(doc, undefined, { fallback: document.createElement('dialog'), locale: 'en-US', say: text => { said.push(text); } });
  expect(said).toHaveLength(1);
  expect(writeText).not.toHaveBeenCalled();
});

it('leaves the inputs out that choose the variant of a quiz', () => {
  const { page, share } = start('```calc\ninput seed = 7 in 1..9\ninput x = 2\n```\n\n:input[x] :input[seed]');
  share({ ...page, quiz: { groups: [{ seed: 'seed' }] } as LivePage['quiz'] });
  expect(writeText.mock.calls).toEqual([['ActiveMD document\n\nInputs\nx = 2\n']]);
});
