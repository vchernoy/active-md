import { MAX_MARKDOWN_DEPTH } from './nesting-limit.js';

/** What one source line is nested in, as far as it is read. */
export class NestedLine {
  /** Quotes, list items and footnotes of the innermost `:::` container that the line continues or starts. */
  private own = 0;
  /** Where the last of them started: the parser first checks for one, then reads it again. */
  private last?: number;
  /** The `*` or `-` of which the rest of the line is not a thematic break (`* * *`). */
  private noBreak?: number | null;

  /** `outer`: the levels outside the innermost `:::` container that holds the line. */
  constructor(private readonly outer = 0) {}

  get depth(): number { return this.outer + this.own; }

  /** Whether a quote, list item or footnote may start at this offset. */
  fits(offset: number): boolean { return this.depth - (this.last === offset ? 1 : 0) < MAX_MARKDOWN_DEPTH; }

  /** One starts at this offset, with this marker. */
  start(offset: number, marker: number | null): void {
    if (this.last !== offset) this.own++;
    this.last = offset;
    // What follows a container of another kind can be a break again: `- > - - -`.
    if (marker !== this.noBreak) delete this.noBreak;
  }

  /** The line continues one that an earlier line started. */
  continue(): void { this.own++; }

  isNoBreak(marker: number | null): boolean { return this.noBreak === marker; }
  setNoBreak(marker: number | null): void { this.noBreak = marker; }
}

/** What the source lines of one document are nested in. */
export class NestedLines {
  private readonly lines = new Map<number, NestedLine>();

  at(number: number): NestedLine {
    let line = this.lines.get(number);
    if (!line) this.lines.set(number, line = new NestedLine());
    return line;
  }

  /** The lines from `first` to `last` are the content of a `:::` container at this depth. They are read anew. */
  contain(first: number, last: number, depth: number): void {
    for (let line = first; line <= last; line++) this.lines.set(line, new NestedLine(depth + 1));
  }
}
