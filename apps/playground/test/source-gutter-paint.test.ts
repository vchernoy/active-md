// @vitest-environment jsdom
import type { RenderMessage } from '@vchernoy/remark-active';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { enableSourceGutter } from '../src/source-gutter';

// jsdom has no layout: every line of the text is one row of 20 pixels here, below a padding of 10.
const LINE = 20, PADDING = 10;
let frames: (() => void)[] = [];
const nextFrame = () => { for (const run of frames.splice(0)) run(); };
const error = (line: number): RenderMessage => ({ line, severity: 'error', message: 'x' });

beforeEach(() => {
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return { top: 0, bottom: 2 * PADDING + this.textContent!.split('\n').length * LINE } as DOMRect;
  });
  Object.assign(Range.prototype, { getClientRects(this: Range) {
    const row = this.startContainer.textContent!.slice(0, this.startOffset).split('\n').length - 1;
    return [{ top: PADDING + row * LINE, height: LINE }];
  } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (Range.prototype as Partial<Range>).getClientRects;
  localStorage.clear();
  document.body.replaceChildren();
});

function page(text: string) {
  document.body.innerHTML = '<div id="wrapper"><div id="layer"></div><textarea id="source"></textarea></div><input type="checkbox" id="option"><p id="note" hidden></p>';
  const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const source = get<HTMLTextAreaElement>('source'), option = get<HTMLInputElement>('option');
  const wrapper = get('wrapper'), layer = get('layer'), note = get('note');
  source.style.cssText = `line-height: ${LINE}px; padding: ${PADDING}px`;
  const size = { width: 300, height: 100 };
  Object.defineProperties(source, { clientWidth: { get: () => size.width }, clientHeight: { get: () => size.height } });
  source.value = text;
  const gutter = enableSourceGutter(source, wrapper, layer, option, note);
  const rows = () => [...layer.children].map(row => {
    const { line, severity } = (row as HTMLElement).dataset;
    return [Number(line), (row as HTMLElement).style.top, severity ?? row.textContent];
  });
  const mirrors = () => document.querySelectorAll('body > div[aria-hidden]').length;
  return { gutter, source, option, wrapper, note, size, rows, mirrors };
}

it('draws the numbers of the visible lines in the next frame, and follows a scroll', () => {
  const { gutter, source, option, wrapper, rows } = page('\n'.repeat(99));
  option.click();
  expect(rows()).toEqual([]);
  nextFrame();
  expect(rows()).toEqual([[1, '10px', '1'], [2, '30px', '2'], [3, '50px', '3'], [4, '70px', '4'], [5, '90px', '5']]);
  expect(wrapper.hasAttribute('data-line-numbers')).toBe(true);
  expect(wrapper.style.getPropertyValue('--line-digits')).toBe('3');
  source.scrollTop = 1000;
  source.dispatchEvent(new Event('scroll'));
  expect(rows()).toHaveLength(5);
  nextFrame();
  expect(rows()[0]).toEqual([50, '-10px', '50']);
  gutter.refresh();
  expect(rows()).toEqual([]);
  // Without the numbers there is no room for them either.
  option.click();
  nextFrame();
  expect([rows(), wrapper.hasAttribute('data-line-numbers')]).toEqual([[], false]);
});

it('reads the styles of the editor when there is room for the numbers, and measures before it draws', () => {
  // The room is a wider padding, so it changes where lines wrap. A measurement after a write lays out the page again.
  const { option, wrapper } = page('a\nb\nc');
  const layer = wrapper.firstElementChild as HTMLElement;
  const log: string[] = [];
  const view = document.defaultView!;
  const read = view.getComputedStyle.bind(view);
  vi.spyOn(view, 'getComputedStyle').mockImplementation(element => {
    log.push(`styles, room for ${wrapper.hasAttribute('data-line-numbers') ? wrapper.style.getPropertyValue('--line-digits') : 'no'} digits`);
    return read(element);
  });
  const measure = Range.prototype.getClientRects;
  Object.assign(Range.prototype, { getClientRects(this: Range) {
    log.push(layer.style.width ? 'measured after drawing' : 'measured');
    return measure.call(this);
  } });
  option.click();
  nextFrame();
  expect(new Set(log)).toEqual(new Set(['styles, room for 2 digits', 'measured']));
  expect(log[0]).toMatch(/^styles/);
  expect(log.filter(entry => entry.startsWith('styles'))).toHaveLength(1);
  expect(layer.style.width).toBe('300px');
});

it('marks the problems of this text, and never those of another one', () => {
  const { gutter, source, rows, mirrors } = page('a\nb\nc');
  gutter.messages('a\nb\nc', [error(2)]);
  nextFrame();
  expect(rows()).toEqual([[2, '30px', 'error']]);
  gutter.messages('an older text', [error(1)]);
  expect(frames).toHaveLength(0);
  expect(rows()).toHaveLength(1);
  source.value = 'new\na\nb\nc';
  gutter.refresh();
  nextFrame();
  expect(rows()).toEqual([]);
  expect(mirrors()).toBe(0);
  gutter.messages('new\na\nb\nc', [error(3)]);
  nextFrame();
  expect(rows()).toEqual([[3, '50px', 'error']]);
  gutter.clear();
  expect(rows()).toEqual([]);
  nextFrame();
  expect(rows()).toEqual([]);
});

it('takes its copy of the text away while the editor has no size or is not in the page', () => {
  const { gutter, source, option, wrapper, size, rows, mirrors } = page('a\nb');
  option.click();
  nextFrame();
  expect(mirrors()).toBe(1);
  size.height = 0;
  source.dispatchEvent(new Event('scroll'));
  nextFrame();
  expect([rows().length, mirrors()]).toEqual([0, 0]);
  size.height = 100;
  gutter.refresh();
  nextFrame();
  expect([rows().length, mirrors()]).toEqual([2, 1]);
  source.remove();
  gutter.refresh();
  nextFrame();
  expect([rows().length, mirrors()]).toEqual([0, 0]);
  expect(wrapper.hasAttribute('data-line-numbers')).toBe(true);
});

it('keeps its copy of the text for a scroll, and builds it again for every other cause', () => {
  const { gutter, source, option } = page('a\nb');
  const copy = () => document.querySelector('body > div[aria-hidden]')!.firstChild;
  option.click();
  nextFrame();
  const first = copy();
  source.dispatchEvent(new Event('scroll'));
  nextFrame();
  expect(copy()).toBe(first);
  gutter.refresh(); // a font may have another width now, and no style tells
  nextFrame();
  expect(copy()).not.toBe(first);
  expect(copy()!.textContent).toBe('a\nb');
});

it('draws nothing while the line height is not a length', () => {
  const { gutter, source, option, rows } = page('a\nb');
  source.style.lineHeight = 'normal';
  option.click();
  nextFrame();
  expect(rows()).toEqual([]);
  source.style.lineHeight = `${LINE}px`;
  gutter.refresh();
  nextFrame();
  expect(rows()).toHaveLength(2);
});

it('says that a text is too long, and only when there is something to show', () => {
  const { gutter, source, option, wrapper, note, rows, mirrors } = page('\n'.repeat(20_000));
  gutter.refresh();
  nextFrame();
  expect(note.hidden).toBe(true);
  option.click();
  nextFrame();
  expect([note.hidden, wrapper.hasAttribute('data-line-numbers'), rows().length, mirrors()]).toEqual([false, false, 0, 0]);
  source.value = 'short';
  gutter.refresh();
  nextFrame();
  expect([note.hidden, wrapper.hasAttribute('data-line-numbers'), rows().length, mirrors()]).toEqual([true, true, 1, 1]);
});
