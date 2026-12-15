// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mount } from '@vchernoy/active-runtime';
import { renderActive } from '@vchernoy/remark-active';
import { mountSculta } from '../src/sculta';

const { createViewer, update, dispose } = vi.hoisted(() => ({
  createViewer: vi.fn(),
  update: vi.fn(),
  dispose: vi.fn(),
}));
vi.mock('../src/sculta-viewer', () => ({ createScultaViewer: createViewer }));

const source = [
  '```calc', 'input size = 5 in 1..20', 'input show = 0 in 0..1', '```', '',
  ':::when[show]', '```sculta', 'model = box({{size}}, 4, 3)', '```', ':::',
].join('\n');
const cleanups: (() => void)[] = [];

function setup(markdown = source) {
  const root = document.createElement('div');
  const rendered = renderActive(markdown, { quizManifest: true });
  root.innerHTML = rendered.html;
  const mounted = mount(root, rendered.quiz ? { quiz: rendered.quiz } : {});
  const stop = mountSculta(root, mounted.session);
  cleanups.push(() => { stop?.(); mounted.destroy(); });
  return { root, session: mounted.session, stop };
}

beforeEach(() => {
  createViewer.mockReset().mockReturnValue({ update, dispose });
  update.mockReset().mockResolvedValue(undefined);
  dispose.mockReset();
});
afterEach(() => { cleanups.splice(0).forEach(cleanup => cleanup()); });

it('keeps the viewer unloaded until the branch shows and updates only with changed script values', async () => {
  const { session, root } = setup();
  expect(createViewer).not.toHaveBeenCalled();
  session.set('show', 1);
  await vi.waitFor(() => expect(root.querySelector('[role=status]')?.textContent).toBe(''));
  expect(update).toHaveBeenCalledExactlyOnceWith('model = box((5), 4, 3)');
  session.set('show', 0);
  session.set('size', 12);
  expect(update).toHaveBeenCalledTimes(1);
  session.set('show', 1);
  await vi.waitFor(() => expect(update).toHaveBeenLastCalledWith('model = box((12), 4, 3)'));
  expect(createViewer).toHaveBeenCalledTimes(1);
});

it.each([
  ['{{missingName}}', 'finite Calc number for missingName'],
  ['{{size + 1}}', 'Calc variable name'],
  ['{{size', 'Calc variable name'],
])('reports invalid substitution %s before loading', (placeholder, error) => {
  const { session, root } = setup(source.replace('{{size}}', placeholder));
  session.set('show', 1);
  expect(root.querySelector('[role=status]')?.textContent).toContain(error);
  expect(createViewer).not.toHaveBeenCalled();
});

it('reports engine failure and retries on a changed script', async () => {
  update.mockRejectedValueOnce(new Error('Sculta exceeded its time limit.'));
  const { session, root } = setup();
  session.set('show', 1);
  await vi.waitFor(() => expect(root.querySelector('[role=status]')?.textContent).toContain('time limit'));
  session.set('size', 12);
  await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(root.querySelector('[role=status]')?.textContent).toBe(''));
});

it('disposes and unsubscribes before a pending build returns', async () => {
  let finish: (() => void) | undefined;
  update.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
  const { session, stop } = setup();
  session.set('show', 1);
  await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  stop?.();
  expect(dispose).toHaveBeenCalledTimes(1);
  finish?.();
  session.set('size', 12);
  await Promise.resolve();
  expect(update).toHaveBeenCalledTimes(1);
});

it('leaves quiz-owned scripts as code instead of binding document Calc values', () => {
  const markdown = [
    '```calc', 'input size = 5 in 1..20', '```', '',
    ':::question{type=number}', '```sculta', 'model = box({{size}}, 4, 3)', '```', '',
    ':answer[size]', ':::', '', '::quiz-submit[Check]',
  ].join('\n');
  const { root, stop } = setup(markdown);
  expect(root.querySelector('[data-active-question] code.language-sculta')).not.toBeNull();
  expect(stop).toBeUndefined();
  expect(createViewer).not.toHaveBeenCalled();
});

it('links the distributed engine license and pinned source without loading the viewer', () => {
  const { root } = setup();
  const links = root.querySelectorAll('.sculta-model a');
  expect(links).toHaveLength(2);
  expect(links[0]?.textContent).toBe('GPL-3.0-or-later license');
  expect(links[0]?.getAttribute('href')).toBe(`${import.meta.env.BASE_URL}licenses/sculta-3d-0.4.7.txt`);
  expect(links[1]?.getAttribute('href')).toBe('https://github.com/wrong-nebula/sculta/tree/v0.4.7');
  expect(createViewer).not.toHaveBeenCalled();
});

it('retries a transient engine failure on reveal without retrying immediately', async () => {
  update.mockRejectedValueOnce(Object.assign(new Error('Sculta could not load.'), { retryable: true }));
  const { session, root } = setup();
  session.set('show', 1);
  await vi.waitFor(() => expect(root.querySelector('[role=status]')?.textContent).toContain('could not load'));
  expect(update).toHaveBeenCalledTimes(1);
  session.set('show', 0);
  session.set('show', 1);
  await vi.waitFor(() => expect(root.querySelector('[role=status]')?.textContent).toBe(''));
  expect(update).toHaveBeenCalledTimes(2);
  expect(createViewer).toHaveBeenCalledTimes(1);
});

it('waits for changed script values after a script failure, even across hide and reveal', async () => {
  update.mockRejectedValueOnce(new Error('Invalid Sculta script.'));
  const { session, root } = setup();
  session.set('show', 1);
  await vi.waitFor(() => expect(root.querySelector('[role=status]')?.textContent).toContain('Invalid Sculta'));
  session.set('show', 0);
  session.set('show', 1);
  expect(update).toHaveBeenCalledTimes(1);
  session.set('size', 12);
  await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2));
});
