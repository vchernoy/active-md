/** The styles that decide where the text of the editor wraps and how high its lines are. */
const textProperties = ['fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'fontVariant', 'lineHeight',
  'letterSpacing', 'wordSpacing', 'textIndent', 'textAlign', 'direction', 'tabSize',
  'whiteSpace', 'overflowWrap', 'wordBreak', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const;

/** The visible part of the editor, without its scroll bar, and how its text is set. Numbers are CSS pixels. */
export type EditorLayout = {
  width: number;
  height: number;
  lineHeight: number;
  paddingTop: number;
  paddingBottom: number;
  font: string;
  textStyles: Record<(typeof textProperties)[number], string>;
};

/**
 * Reads everything about the editor that the gutter needs, in one go: a read after a write makes the browser lay out
 * the page again. Undefined when the line height is not a length, as with `normal`: then nothing can be placed.
 */
export function readEditorLayout(source: HTMLTextAreaElement): EditorLayout | undefined {
  const style = source.ownerDocument.defaultView!.getComputedStyle(source);
  const lineHeight = Number.parseFloat(style.lineHeight);
  if (!(lineHeight > 0)) return undefined;
  return {
    width: source.clientWidth,
    height: source.clientHeight,
    lineHeight,
    paddingTop: Number.parseFloat(style.paddingTop),
    paddingBottom: Number.parseFloat(style.paddingBottom),
    font: style.font,
    textStyles: Object.fromEntries(textProperties.map(p => [p, style[p]])) as EditorLayout['textStyles'],
  };
}
