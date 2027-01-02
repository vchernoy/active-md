// @vitest-environment jsdom
import type { InputValue } from '@vchernoy/calc';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createChanges } from '../src/changes';
import { createReaderProgress } from '../src/reader-progress';
import { createViewPane } from '../src/view-pane';
import { stubRender } from './render-stub';

beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }); });
afterEach(() => { vi.unstubAllGlobals(); });

const text = '```calc\ninput x = 2 in 1..10\n```\n\n:input[x] :value[x * 10]';
const quiz = '```calc\ninput x = 2 in 1..10\ninput variant = 1 in 1..9\n```\n\n:input[x]\n\n:::question{type=number}\nTen and :value[variant]?\n\n:answer[10]\n:::\n\n::quiz-submit[Check]{seed=variant}';

function start(content = text) {
  const source = document.createElement('textarea');
  source.value = content;
  const doc = document.createElement('article');
  document.body.replaceChildren(doc);
  const state = document.createElement('p'), mathHint = document.createElement('p'), button = document.createElement('button');
  const turns = createChanges(), progress = createReaderProgress();
  const offered: boolean[] = [];
  const saved: [string, [string, InputValue][]][] = [];
  const savedInputs = { of: vi.fn((_: string): Map<string, InputValue> | undefined => undefined), save: (of: string, values: ReadonlyMap<string, InputValue>) => { saved.push([of, [...values]]); } };
  const highlight = { on: false, wanted: () => highlight.on };
  const { render, asked, answer } = stubRender();
  const view = createViewPane({ source, doc, state, mathHint, pageButtons: [button], locale: 'en-US', turns, render, highlight, progress, savedInputs,
    options: { offerQuiz: quiz => { offered.push(!!quiz?.groups.length); } } });
  const set = (name: string, value: string) => {
    const control = doc.querySelector<HTMLInputElement>(`[data-active-input="${name}"]`)!;
    control.value = value;
    control.dispatchEvent(new Event('input'));
  };
  const output = () => doc.querySelector('output')?.textContent;
  return { source, doc, state, button, turns, progress, offered, saved, savedInputs, highlight, asked, answer, view, set, output, active: () => {
    expect(!!doc.inert).toBe(button.disabled);
    return !button.disabled;
  } };
}

it('shows the text as a page that works', async () => {
  const { state, offered, savedInputs, asked, answer, view, set, output, active } = start();
  void view.show();
  expect([state.textContent, active(), view.page()]).toEqual(['Rendering…', false, undefined]);
  expect(asked).toMatchObject([{ text, colorCode: false }]);
  await answer();
  expect([state.textContent, active(), output()]).toEqual(['', true, '20']);
  expect(view.page()).toMatchObject({ quiz: { groups: [] } });
  expect(savedInputs.of.mock.calls).toEqual([[text]]);
  expect(offered).toEqual([false]);
  set('x', '3');
  expect(output()).toBe('30');
});

it('starts with the values saved for the text, and saves what the reader changes, without quiz seeds', async () => {
  const { saved, savedInputs, offered, answer, view, set, doc } = start(quiz);
  savedInputs.of.mockReturnValue(new Map([['x', 4]]));
  void view.show();
  await answer();
  expect(doc.querySelector<HTMLInputElement>('[data-active-input="x"]')!.value).toBe('4');
  expect(offered).toEqual([true]);
  expect(saved).toEqual([]);
  set('x', '5');
  expect(saved).toEqual([[quiz, [['x', 5]]]]);
});

it('takes values and quiz progress from one page to the next', async () => {
  const { doc, answer, view, set, savedInputs } = start(quiz);
  void view.show();
  await answer();
  set('x', '7');
  doc.querySelector<HTMLButtonElement>('.active-quiz-check')!.click();
  const { groups } = view.page()!.mounted.quizState();
  expect(groups).toMatchObject([{ status: 'started' }]);
  view.leave();
  expect(view.page()).toBeUndefined();
  savedInputs.of.mockClear();
  void view.show();
  await answer();
  expect(view.page()!.mounted.session.allInputValues().get('x')).toBe(7);
  expect(view.page()!.mounted.quizState().groups).toEqual(groups);
  expect(savedInputs.of).not.toHaveBeenCalled(); // the values of this tab win
});

it('forgets them with the text they belong to', async () => {
  const { progress, answer, view, set, output } = start();
  void view.show();
  await answer();
  set('x', '7');
  view.discard();
  expect([progress.inputs(), progress.quiz(), view.page()]).toEqual([undefined, undefined, undefined]);
  void view.show();
  await answer();
  expect(output()).toBe('20');
});

it('leaves the last page visible but inactive, and says so', async () => {
  const { state, doc, answer, view, output, active } = start();
  void view.show();
  await answer();
  view.leave();
  expect([state.textContent, active(), output()]).toEqual(['', false, '20']);
  void view.show();
  expect(state.textContent).toBe('Rendering… Showing the last completed preview (inactive).');
  await answer({ kind: 'timeout' });
  expect(state.textContent).toBe('Rendering timed out. This document may be too complex. Try simplifying it. Showing the last completed preview (inactive).');
  expect([active(), output(), view.page()]).toEqual([false, '20', undefined]);
  doc.replaceChildren();
  void view.show();
  await answer({ kind: 'timeout' });
  expect(state.textContent).toBe('Rendering timed out. This document may be too complex. Try simplifying it.');
});

it('says that a document can not be shown when it can not be mounted', async () => {
  const { state, doc, offered, answer, view, active } = start();
  void view.show();
  await answer({ kind: 'ok', payload: { html: '<p>no document</p>', messages: [] } });
  expect([state.textContent, doc.childNodes.length, active()]).toEqual(['The document could not be rendered. Try simplifying it.', 0, false]);
  expect(offered).toEqual([false]);
});

it.each<[string, (page: ReturnType<typeof start>) => void]>([
  ['something else is shown', ({ turns }) => turns.add()],
  ['the text is another one', ({ source }) => { source.value = 'other'; }],
  ['a new View began', ({ view }) => { void view.show(); }],
])('drops an answer when %s by then', async (_, change) => {
  const page = start();
  void page.view.show();
  change(page);
  await page.answer();
  expect([page.view.page(), page.doc.childNodes.length, page.state.textContent, page.offered]).toEqual([undefined, 0, 'Rendering…', []]);
});

it('stops what runs in a page when it ends', async () => {
  const disconnect = vi.fn();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect = disconnect; });
  const { answer, view } = start();
  for (const end of [view.leave, view.discard, view.show]) {
    void view.show();
    await answer();
    const destroy = vi.spyOn(view.page()!.mounted, 'destroy');
    disconnect.mockClear();
    void end();
    expect([destroy.mock.calls.length, disconnect.mock.calls.length]).toEqual([1, 1]);
  }
});

it('drops a cancelled answer', async () => {
  const { state, offered, answer, view } = start();
  void view.show();
  await answer({ kind: 'cancelled' });
  expect([view.page(), state.textContent, offered]).toEqual([undefined, 'Rendering…', []]);
});

it('accepts what came with a link only once the page works', async () => {
  const { progress, answer, view, output } = start();
  progress.takeFromLink(new Map<string, InputValue>([['x', 9], ['gone', 1]]), undefined);
  void view.show();
  await answer({ kind: 'unavailable' });
  expect(progress.unaccepted()).toBe(true);
  void view.show();
  await answer();
  expect([progress.unaccepted(), output()]).toEqual([false, '90']);
});

it('asks for marked code when colors are wanted', () => {
  const { highlight, asked, view } = start();
  highlight.on = true;
  void view.show();
  expect(asked).toMatchObject([{ colorCode: true }]);
});
