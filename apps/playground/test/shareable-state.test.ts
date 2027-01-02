// @vitest-environment jsdom
import type { InputValue } from '@vchernoy/calc';
import { mount } from '@vchernoy/active-runtime';
import type { RenderOutcome } from '@vchernoy/active-runtime/render';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createReaderProgress } from '../src/reader-progress';
import { createShareableState } from '../src/shareable-state';
import type { LivePage } from '../src/view-pane';
import { renderedText, stubRender } from './render-stub';

beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }); });
afterEach(() => { vi.unstubAllGlobals(); });

const text = '```calc\ninput x = 2 in 1..10\ninput variant = 1 in 1..9\n```\n\n:input[x] :value[variant]\n\n:::question{type=number}\nTen and :value[variant]?\n\n:answer[10]\n:::\n\n::quiz-submit[Check]{seed=variant}';
function start() {
  const page: { live: LivePage | undefined } = { live: undefined };
  const progress = createReaderProgress();
  const savedInputs = { of: vi.fn((_: string): Map<string, InputValue> | undefined => undefined) };
  const { render, asked, answer } = stubRender();
  const state = createShareableState({ page: () => page.live, progress, savedInputs, render, locale: 'en-US' });
  return { page, progress, savedInputs, asked, answer, state };
}
function mounted(x: number): LivePage {
  const outcome = renderedText(text);
  if (outcome.kind !== 'ok') throw new Error(outcome.kind);
  const root = document.createElement('div');
  root.innerHTML = outcome.payload.html;
  const quiz = outcome.payload.quiz!;
  return { mounted: mount(root, { quiz, initialInputs: new Map([['x', x]]) }), quiz };
}
const same = () => true;
const x = (value: number) => new Map([['x', value]]);

it('takes the values of the live page, without quiz seeds and without rendering', async () => {
  const { page, asked, state } = start();
  page.live = mounted(5);
  expect(await state.values(text, same)).toEqual(x(5));
  expect(asked).toEqual([]);
});

it('takes the values kept since the last page, once the text is known to render', async () => {
  const { progress, savedInputs, asked, answer, state } = start();
  progress.keep(mounted(6).mounted);
  const values = state.values(text, same);
  expect(asked).toMatchObject([{ text }]);
  await answer();
  expect(await values).toEqual(x(6));
  expect(savedInputs.of).not.toHaveBeenCalled();
});

it('checks the saved values as a page would, and shares the defaults without them', async () => {
  const { savedInputs, answer, state } = start();
  savedInputs.of.mockReturnValueOnce(new Map<string, InputValue>([['x', 7], ['variant', 3], ['gone', 1]])).mockReturnValueOnce(x(99));
  for (const expected of [7, 2, 2]) {
    const values = state.values(text, same);
    await answer();
    expect(await values).toEqual(x(expected));
  }
  expect(savedInputs.of.mock.calls).toEqual([[text], [text], [text]]);
});

it('prefers a page that was mounted while the text was rendered', async () => {
  const { page, progress, answer, state } = start();
  progress.keep(mounted(6).mounted);
  const values = state.values(text, same);
  page.live = mounted(8);
  await answer();
  expect(await values).toEqual(x(8));
});

it('has no values when the text changed, or could not be rendered or mounted', async () => {
  const { page, answer, state } = start();
  let unchanged = true;
  const late = state.values(text, () => unchanged);
  unchanged = false;
  page.live = mounted(8);
  await answer();
  expect(await late).toBeUndefined();
  page.live = undefined;
  // A page with a flowchart watches its size, so this one can't be mounted here.
  vi.stubGlobal('ResizeObserver', class { constructor() { throw new Error('no observer'); } });
  const failures: RenderOutcome[] = [{ kind: 'timeout' }, { kind: 'cancelled' },
    ...['<p>x</p>', '<div class="active-doc"><div class="active-flow-scroll"></div></div>'].map(html => ({ kind: 'ok' as const, payload: { html, messages: [] } }))];
  for (const outcome of failures) {
    const values = state.values(text, same);
    await answer(outcome);
    expect([outcome, await values]).toEqual([outcome, undefined]);
  }
});

const started = { version: 1, groups: [{ status: 'idle' }, { status: 'started' }] };
it('takes quiz progress from the live page, else what is kept, and only after a start', () => {
  const { page, progress, state } = start();
  expect(state.quiz()).toBeUndefined();
  progress.takeFromLink(undefined, started);
  progress.accept();
  expect(state.quiz()).toBe(started);
  page.live = mounted(5);
  expect(state.quiz()).toBeUndefined(); // the live page says: Not started
  page.live = { ...page.live, mounted: { ...page.live.mounted, quizState: () => started as never } };
  expect(state.quiz()).toBe(started);
});

it('ignores a quiz state of another shape', () => {
  const { progress, state } = start();
  for (const quiz of [1, 'x', {}, { groups: 1 }, { groups: [] }, { groups: [{ status: 'idle' }] }]) {
    progress.takeFromLink(undefined, quiz);
    progress.accept();
    expect(state.quiz()).toBeUndefined();
  }
});

it('never passes on what came with a link and was not accepted', async () => {
  const { progress, asked, answer, state } = start();
  progress.takeFromLink(x(9), started);
  expect(state.unaccepted()).toBe(true);
  expect(await state.values(text, same)).toBeUndefined();
  expect(state.quiz()).toBeUndefined();
  expect(asked).toEqual([]);
  progress.accept();
  const values = state.values(text, same);
  progress.takeFromLink(x(9), undefined);
  await answer();
  expect(await values).toBeUndefined();
});
