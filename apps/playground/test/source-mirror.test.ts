// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EditorLayout } from '../src/editor-layout';
import type { SourceLines } from '../src/gutter-content';
import { createSourceMirror } from '../src/source-mirror';
import { sourceLineStarts } from '../src/source-navigation';

const LINE = 20;
/** The ranges that were measured, as start and end offsets. */
let measured: [number, number][] = [];

// jsdom has no layout. Here the copy starts 5 pixels below the top of the window, every line of the text has one visual
// row, and a character is 4 pixels lower than its row and 8 pixels less high.
beforeEach(() => {
  measured = [];
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const style = (this as HTMLElement).style;
    const height = Number.parseFloat(style.paddingTop) + this.textContent!.split('\n').length * LINE + Number.parseFloat(style.paddingBottom);
    return { top: 5, bottom: 5 + height } as DOMRect;
  });
  Object.assign(Range.prototype, { getClientRects(this: Range) {
    measured.push([this.startOffset, this.endOffset]);
    const row = this.startContainer.textContent!.slice(0, this.startOffset).split('\n').length - 1;
    return [{ top: 5 + 16 + row * LINE + 4, height: LINE - 8 }];
  } });
});
afterEach(() => {
  vi.restoreAllMocks();
  delete (Range.prototype as Partial<Range>).getClientRects;
  delete (Range.prototype as Partial<Range>).getBoundingClientRect;
  document.body.replaceChildren();
});

const linesOf = (text: string): SourceLines => ({ text, starts: sourceLineStarts(text) });
const layoutOf = (width = 300, styles: Partial<EditorLayout['textStyles']> = {}): EditorLayout => ({
  width, height: 200, lineHeight: LINE, paddingTop: 16, paddingBottom: 7, font: '',
  textStyles: { fontSize: '14px', paddingTop: '16px', paddingBottom: '7px', ...styles } as EditorLayout['textStyles'],
});
const box = () => document.body.firstElementChild as HTMLElement;

it('copies the text as one text node and the styles of the editor, hidden from everybody', () => {
  createSourceMirror(document).show(linesOf('<b>a</b>\nb'), layoutOf(300, { paddingLeft: '44px', tabSize: '2' }));
  expect(document.body.children).toHaveLength(1);
  expect(box().childNodes).toHaveLength(1);
  expect(box().firstChild).toBeInstanceOf(Text);
  expect(box().textContent).toBe('<b>a</b>\nb');
  expect(box().getAttribute('aria-hidden')).toBe('true');
  expect(box().style).toMatchObject({ position: 'fixed', visibility: 'hidden', width: '300px', fontSize: '14px', paddingLeft: '44px', tabSize: '2' });
});

it('makes an empty last line measurable, and only that', () => {
  const mirror = createSourceMirror(document);
  const textOf = (text: string) => { mirror.show(linesOf(text), layoutOf()); return box().textContent; };
  expect(textOf('')).toBe('\u200b');
  expect(textOf('a\n')).toBe('a\n\u200b');
  expect(textOf('a\nb')).toBe('a\nb');
});

it('keeps the copy for the same lines and builds it again for other lines, another width or other styles', () => {
  const mirror = createSourceMirror(document);
  const lines = linesOf('a\nb');
  const shown = (now: SourceLines, layout: EditorLayout) => { mirror.show(now, layout); return box().firstChild; };
  const first = shown(lines, layoutOf());
  const element = box();
  expect(shown(lines, layoutOf())).toBe(first);
  const wider = shown(lines, layoutOf(400));
  expect(wider).not.toBe(first);
  expect(box().style.width).toBe('400px');
  const larger = shown(lines, layoutOf(400, { fontSize: '20px' }));
  expect(larger).not.toBe(wider);
  expect(box().style.fontSize).toBe('20px');
  expect(shown(linesOf('a\nc'), layoutOf(400, { fontSize: '20px' }))).not.toBe(larger);
  expect(box().textContent).toBe('a\nc');
  expect(box()).toBe(element);
  expect(document.body.children).toHaveLength(1);
});

it('builds the same lines again once after they were outdated', () => {
  const mirror = createSourceMirror(document);
  const lines = linesOf('a');
  mirror.show(lines, layoutOf());
  const first = box().firstChild;
  mirror.outdate();
  expect(box().firstChild).toBe(first);
  mirror.show(lines, layoutOf());
  const second = box().firstChild;
  expect(second).not.toBe(first);
  mirror.show(lines, layoutOf());
  expect(box().firstChild).toBe(second);
});

it('leaves the page and comes back', () => {
  const mirror = createSourceMirror(document);
  mirror.remove();
  const lines = linesOf('a');
  mirror.show(lines, layoutOf());
  mirror.remove();
  expect(document.body.children).toHaveLength(0);
  mirror.show(lines, layoutOf());
  expect(box().textContent).toBe('a');
});

it('measures where lines start from the top of the copy, and the end of the text', () => {
  const topOf = createSourceMirror(document).show(linesOf('a\nbb\n'), layoutOf());
  expect([0, 1, 2, 3].map(topOf)).toEqual([16, 36, 56, 76]);
});

it('measures the first whole character of a line, its line break or the sentinel', () => {
  const topOf = createSourceMirror(document).show(linesOf('a\n😀b\n\n\tc\n'), layoutOf());
  for (const line of [1, 2, 3, 4]) topOf(line);
  expect(measured).toEqual([[2, 4], [6, 7], [7, 8], [10, 11]]);
});

it('uses the box of the whole range where a browser has none for its parts', () => {
  Object.assign(Range.prototype, { getClientRects: () => [], getBoundingClientRect: () => ({ top: 105, height: LINE }) });
  expect(createSourceMirror(document).show(linesOf('a\nb'), layoutOf())(1)).toBe(100);
});
