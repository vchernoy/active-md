import type { EditorLayout } from './editor-layout';
import type { SourceLines } from './gutter-content';
import type { TopOf } from './visible-lines';

/**
 * A hidden copy of the editor's text, which wraps as the editor does. A textarea can't say where its lines are; the copy can.
 * It stays in the page between paints, because laying out a long text is slow.
 */
export type SourceMirror = {
  /** Makes the copy show these lines as the editor does. It is built again only for other lines, another width or other styles, or after `outdate`. */
  show(lines: SourceLines, layout: EditorLayout): TopOf;
  /** Something else may have moved the lines, such as a font that has loaded: the next `show` builds the copy again. */
  outdate(): void;
  /** Takes the copy out of the page, until the next `show`. */
  remove(): void;
};

export function createSourceMirror(document: Document): SourceMirror {
  let box: HTMLDivElement | undefined;
  /** What is in the box now; undefined when it must be built again. */
  let built: { lines: SourceLines; key: string; text: Text } | undefined;
  return {
    show(lines, layout) {
      if (!box) {
        box = hiddenBox(document);
        document.body.append(box);
      }
      const key = [layout.width, ...Object.values(layout.textStyles)].join('|');
      if (built?.lines !== lines || built.key !== key) {
        Object.assign(box.style, layout.textStyles, { width: layout.width + 'px' });
        // One text node, never HTML. The zero-width sentinel makes a trailing empty logical line measurable.
        const text = document.createTextNode(lines.text + (!lines.text || lines.text.endsWith('\n') ? '\u200b' : ''));
        box.replaceChildren(text);
        built = { lines, key, text };
      }
      return measureLines(box, built.text, lines.starts, layout);
    },
    outdate() { built = undefined; },
    remove() {
      box?.remove();
      box = undefined;
      built = undefined;
    },
  };
}

function hiddenBox(document: Document): HTMLDivElement {
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  Object.assign(box.style, { position: 'fixed', top: '0', left: '0', visibility: 'hidden',
    pointerEvents: 'none', boxSizing: 'border-box', border: '0', margin: '0', overflow: 'visible' });
  return box;
}

function measureLines(box: HTMLElement, text: Text, starts: readonly number[],
  { lineHeight, paddingTop, paddingBottom }: EditorLayout): TopOf {
  const origin = box.getBoundingClientRect().top;
  const range = box.ownerDocument.createRange();
  return line => {
    if (line === starts.length) return box.getBoundingClientRect().bottom - origin - paddingBottom;
    if (line === 0) return paddingTop;
    const at = starts[line]!;
    range.setStart(text, at);
    // A collapsed caret at a newline boundary can belong to the preceding line.
    // Measure the first complete code point (including a newline or trailing sentinel).
    const size = (text.data.codePointAt(at) ?? 0) > 0xffff ? 2 : 1;
    range.setEnd(text, Math.min(at + size, text.length));
    const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
    return rect.top - origin + (rect.height - lineHeight) / 2;
  };
}
