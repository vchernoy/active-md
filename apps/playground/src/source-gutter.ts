import type { RenderMessage } from '@vchernoy/remark-active';
import { readEditorLayout } from './editor-layout';
import { createGutterState } from './gutter-content';
import { drawGutterRows } from './gutter-rows';
import { rememberLineNumberOption } from './line-number-option';
import { schedulePaints } from './paint-schedule';
import { createSourceMirror } from './source-mirror';
import { visibleLines } from './visible-lines';

export { diagnosticLineMarks } from './gutter-content';

/** Native textarea remains the only editor and focus target. A hidden, single text-node mirror
 * measures the same wrapped line boxes; build only visible decorative rows. Never insert source as HTML. */
export function enableSourceGutter(source: HTMLTextAreaElement, wrapper: HTMLElement, layer: HTMLElement,
  option: HTMLInputElement, note: HTMLElement): { clear(): void; messages(text: string, messages: readonly RenderMessage[]): void; refresh(): void } {
  const state = createGutterState();
  const mirror = createSourceMirror(source.ownerDocument);

  function hide() {
    layer.replaceChildren();
    mirror.remove();
  }

  function paint() {
    if (!source.isConnected || source.clientWidth === 0 || source.clientHeight === 0) return hide();
    const content = state.contentOf(source.value, option.checked);
    note.hidden = !content.unavailable;
    wrapper.toggleAttribute('data-line-numbers', content.numbers);
    wrapper.style.setProperty('--line-digits', String(content.digits));
    if (!content.lines) return hide();
    // From here on: read the editor, write the mirror, measure it, and only then write the rows. Each read
    // after a write lays out the page again. The attribute and the digits above set the editor's left padding.
    const layout = readEditorLayout(source);
    if (!layout) return;
    const topOf = mirror.show(content.lines, layout);
    const visible = visibleLines(topOf, content.lines.starts.length, source.scrollTop, layout.height);
    drawGutterRows(layer, visible, content, layout);
  }

  const repaint = schedulePaints(source, () => {
    mirror.outdate();
    layer.replaceChildren(); // never display coordinates belonging to another text/geometry
  }, paint);
  rememberLineNumberOption(option, repaint);
  return {
    clear() { state.clearProblems(); repaint(); },
    messages(text, messages) {
      if (text !== source.value) return;
      state.setProblems(text, messages);
      repaint();
    },
    refresh: repaint,
  };
}
