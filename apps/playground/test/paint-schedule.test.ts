// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { schedulePaints } from '../src/paint-schedule';

let frames: (() => void)[] = [];
let resized = () => {};
let observed: unknown[] = [];
let fontLoaded = () => {};
let log: string[] = [];
const nextFrame = () => { for (const run of frames.splice(0)) run(); };
const start = () => {
  const source = document.createElement('textarea');
  const own = log; // the window keeps the listeners of earlier tests
  const repaint = schedulePaints(source, () => own.push('erase'), () => own.push('paint'));
  return { source, repaint };
};

beforeEach(() => {
  frames = []; observed = []; log = [];
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resized = callback; }
    observe(target: unknown) { observed.push(target); }
  });
  Object.defineProperty(document, 'fonts', { configurable: true,
    value: { addEventListener(type: string, listener: () => void) { if (type === 'loadingdone') fontLoaded = listener; } } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete (document as { fonts?: unknown }).fonts;
});

it('does nothing until there is a cause', () => {
  const { source } = start();
  expect(observed).toEqual([source]);
  expect(frames).toHaveLength(0);
  expect(log).toEqual([]);
});

it('erases at once and paints in the next frame, once for many causes', () => {
  const { source, repaint } = start();
  repaint();
  expect(log).toEqual(['erase']);
  source.dispatchEvent(new Event('scroll'));
  repaint();
  expect(frames).toHaveLength(1);
  nextFrame();
  expect(log).toEqual(['erase', 'erase', 'paint']);
  repaint();
  nextFrame();
  expect(log).toEqual(['erase', 'erase', 'paint', 'erase', 'paint']);
});

it('keeps the old picture until the next frame after a scroll', () => {
  const { source } = start();
  for (const painted of [['paint'], ['paint', 'paint']]) {
    source.dispatchEvent(new Event('scroll'));
    expect(log).toEqual(painted.slice(1));
    nextFrame();
    expect(log).toEqual(painted);
  }
});

it.each([
  ['the editor has another size', () => resized()],
  ['the window has another size', () => window.dispatchEvent(new Event('resize'))],
  ['a font has loaded', () => fontLoaded()],
])('erases when %s', (_, cause) => {
  start();
  cause();
  expect(log).toEqual(['erase']);
  nextFrame();
  expect(log).toEqual(['erase', 'paint']);
});

it('can be asked again from a paint, also after one that failed', () => {
  let paints = 0;
  const repaint = schedulePaints(document.createElement('textarea'), () => {}, () => {
    if (++paints === 1) { repaint(); throw new Error('first paint'); }
  });
  repaint();
  expect(nextFrame).toThrow('first paint');
  nextFrame();
  expect(paints).toBe(2);
});

it('works in a browser without animation frames, ResizeObserver and a font list', () => {
  vi.stubGlobal('requestAnimationFrame', undefined);
  vi.stubGlobal('ResizeObserver', undefined);
  delete (document as { fonts?: unknown }).fonts;
  vi.useFakeTimers();
  const { repaint } = start();
  repaint();
  vi.advanceTimersByTime(15);
  expect(log).toEqual(['erase']);
  vi.advanceTimersByTime(1);
  expect(log).toEqual(['erase', 'paint']);
});
