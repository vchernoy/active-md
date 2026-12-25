/** Renderer locations use 1-based logical lines and UTF-16 columns, as does Calc's lexer.
 * An invalid line has no target; a column past the end of a line stops at its end.
 * Textareas normalize CRLF, but handling all line endings also makes the mapper reusable.
 */
export function sourceOffset(text: string, line?: number, column?: number): number | undefined {
  if (line === undefined || !Number.isSafeInteger(line) || line < 1) return undefined;
  if (column !== undefined && (!Number.isSafeInteger(column) || column < 1)) return undefined;
  const ends = /\r\n?|\n/g;
  let start = 0;
  for (let n = 1; n < line; n++) {
    const match = ends.exec(text);
    if (!match) return undefined;
    start = ends.lastIndex;
  }
  const end = ends.exec(text)?.index ?? text.length;
  let at = Math.min(start + (column ?? 1) - 1, end);
  // Do not break a surrogate pair if a diagnostic came from an imprecise external source.
  if (at > start && at < end && /[\uDC00-\uDFFF]/.test(text[at]!) && /[\uD800-\uDBFF]/.test(text[at - 1]!)) at--;
  return at;
}

/** Reveal a caret in a native textarea without altering its value or undo history.
 * A short-lived mirror uses the textarea's actual width, wrap, tab and font metrics.
 * Copying the complete line context retains the wrap points before and after the caret.
 */
export function revealSourceOffset(source: HTMLTextAreaElement, offset: number): void {
  source.focus({ preventScroll: true });
  source.setSelectionRange(offset, offset);
  const document = source.ownerDocument;
  const view = document.defaultView!;
  const style = view.getComputedStyle(source);
  const mirror = document.createElement('div');
  mirror.setAttribute('aria-hidden', 'true');
  const properties = ['fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'fontVariant', 'lineHeight',
    'letterSpacing', 'wordSpacing', 'textIndent', 'textAlign', 'direction', 'tabSize',
    'whiteSpace', 'overflowWrap', 'wordBreak', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const;
  for (const property of properties) mirror.style[property] = style[property];
  Object.assign(mirror.style, {
    position: 'fixed', top: '0', left: '0', visibility: 'hidden', pointerEvents: 'none',
    boxSizing: 'border-box', width: source.clientWidth + 'px', border: '0', margin: '0',
  });
  // Make a trailing empty line measurable, without changing the editor's text.
  const text = document.createTextNode(source.value + '\u200b');
  mirror.append(text);
  document.body.append(mirror);
  try {
    const range = document.createRange();
    range.setStart(text, offset);
    range.collapse(true);
    const caret = range.getBoundingClientRect();
    const origin = mirror.getBoundingClientRect();
    const y = caret.top - origin.top;
    const x = caret.left - origin.left;
    const lineHeight = Number.parseFloat(style.lineHeight) || 16;
    if (y < source.scrollTop || y + lineHeight > source.scrollTop + source.clientHeight) {
      source.scrollTop = Math.max(0, y - source.clientHeight / 2);
    }
    if (x < source.scrollLeft || x > source.scrollLeft + source.clientWidth) {
      source.scrollLeft = Math.max(0, x - source.clientWidth / 2);
    }
    // The Playground has sticky header/footer regions and can scroll as a page as well.
    const viewportY = source.getBoundingClientRect().top + y - source.scrollTop;
    const margin = Math.min(100, view.innerHeight / 4);
    if (viewportY < margin || viewportY + lineHeight > view.innerHeight - margin) {
      view.scrollBy(0, viewportY - view.innerHeight / 2);
    }
  } finally {
    mirror.remove();
  }
}
