// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startPageExtras } from '../src/page-extras';

const load = vi.hoisted(() => ({ count: 0, highlightView: (_doc: HTMLElement, _signal: AbortSignal): Promise<void> => Promise.resolve() }));
vi.mock('../src/highlight', () => { load.count++; return { highlightView: (doc: HTMLElement, signal: AbortSignal) => load.highlightView(doc, signal) }; });

beforeEach(() => {
  load.count = 0;
  vi.resetModules();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 500 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 300 });
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const name of ['scrollWidth', 'clientWidth']) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
});

const python = '<pre><code data-active-highlight="python">x = 1</code></pre>';
function page(html: string) {
  const doc = document.createElement('article');
  doc.innerHTML = html;
  return { doc, hint: document.createElement('p') };
}
const settled = () => new Promise(done => setTimeout(done, 20));

it('hints at wide formulas until it is stopped', () => {
  const { doc, hint } = page('<div class="active-math-display">formula</div>');
  const stop = startPageExtras(doc, hint, false);
  expect(hint.hidden).toBe(false);
  stop();
  expect(hint.hidden).toBe(true);
});

it('colors Python code when it is wanted, until it is stopped', async () => {
  const { doc, hint } = page(python);
  const highlightView = vi.spyOn(load, 'highlightView');
  const stop = startPageExtras(doc, hint, true);
  await vi.waitFor(() => expect(highlightView).toHaveBeenCalledOnce());
  const [colored, signal] = highlightView.mock.calls[0]!;
  expect(colored).toBe(doc);
  expect(signal.aborted).toBe(false);
  stop();
  expect(signal.aborted).toBe(true);
});

it.each([['it is not wanted', python, false], ['there is no Python code', '<pre><code>x</code></pre>', true]])('loads nothing when %s', async (_, html, wanted) => {
  const { doc, hint } = page(html);
  const stop = startPageExtras(doc, hint, wanted);
  await settled();
  expect(load.count).toBe(0);
  stop();
});

it('colors nothing when it is stopped while the helper loads, and ignores a failure of the helper', async () => {
  const { doc, hint } = page(python);
  const highlightView = vi.spyOn(load, 'highlightView').mockRejectedValue(new Error('offline'));
  highlightView.mockClear();
  startPageExtras(doc, hint, true)();
  await settled();
  expect(highlightView).not.toHaveBeenCalled();
  startPageExtras(doc, hint, true);
  await vi.waitFor(() => expect(highlightView).toHaveBeenCalledOnce());
  await settled(); // an unhandled rejection would fail the run
});
