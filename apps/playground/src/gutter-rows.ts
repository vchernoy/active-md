import type { EditorLayout } from './editor-layout';
import type { GutterContent, LineMark } from './gutter-content';
import type { VisibleLine } from './visible-lines';

/** Replaces what is drawn in the layer by one decorative row for each visible line that has a number or a mark. */
export function drawGutterRows(layer: HTMLElement, lines: readonly VisibleLine[],
  { numbers, marks }: Pick<GutterContent, 'numbers' | 'marks'>,
  { width, height, lineHeight, font }: Pick<EditorLayout, 'width' | 'height' | 'lineHeight' | 'font'>): void {
  layer.style.width = width + 'px';
  layer.style.height = height + 'px';
  layer.style.font = font;
  const rows = layer.ownerDocument.createDocumentFragment();
  for (const line of lines) {
    const mark = marks.get(line.number);
    if (!numbers && !mark) continue;
    const row = gutterRow(layer.ownerDocument, line.number, numbers, mark);
    row.style.top = line.top + 'px';
    row.style.height = Math.max(lineHeight, line.height) + 'px';
    rows.append(row);
  }
  layer.replaceChildren(rows);
}

function gutterRow(document: Document, number: number, numbered: boolean, mark: LineMark | undefined): HTMLElement {
  const row = document.createElement('div');
  row.className = 'source-line';
  row.dataset.line = String(number);
  if (mark) {
    row.dataset.severity = mark.severity;
    row.dataset.count = String(mark.count);
  }
  if (numbered) {
    const label = document.createElement('span');
    label.className = 'source-line-number';
    label.textContent = String(number);
    row.append(label);
  }
  return row;
}
