import type { VFile } from 'vfile';

/**
 * The deepest Markdown nesting that is parsed (#670): quotes, list items, footnotes, `:::` containers, emphasis, links
 * and directive labels, counted together from the page down. The parser and the tree walks after it have no limit of
 * their own: lists overflowed the stack at about 800 levels in Node and 400 on half the stack, and the time grew with
 * the square of the depth. Each level of `:::` or of a quote also costs a pass over the lines in it, so this is less than
 * the 100 of formulas. Real documents rarely nest more than 10 levels; 50 of them need a tenth of Node's stack.
 */
export const MAX_MARKDOWN_DEPTH = 50;

/** The positioned message for Markdown deeper than {@link MAX_MARKDOWN_DEPTH}, reported once per document. */
export const MARKDOWN_TOO_DEEP = `Markdown nests more than ${MAX_MARKDOWN_DEPTH} levels deep; the markers from here on are shown as text`;

export type Point = { line: number; column: number; offset: number };

/** The places of one document that were too deep. Only the first one is kept, whatever the order they are found in. */
export class TooDeep {
  private first?: Point;

  add({ line, column, offset }: Point): void {
    if (!this.first || offset < this.first.offset) this.first = { line, column, offset };
  }

  report(file: VFile): void {
    if (!this.first) return;
    const { line, column } = this.first;
    const message = file.message(MARKDOWN_TOO_DEEP, { place: { line, column } });
    message.source = 'active-md';
    message.ruleId = 'error';
  }
}
