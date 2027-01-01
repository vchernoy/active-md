/** Lines that were read as the continuation of the line above them (#361), and the hint that an error in one gets. */
import type { Diagnostic } from './types.js';
import type { GluedLine, TokenCursor } from './token-cursor.js';

/** A region where a newline was read as a space: from `start`, before the newline, to the end of the line that continues. */
export type Glue = { block: string; start: number; end: number; line: number; prevLine: number };

/** The glued lines of one statement, which ends before the token at index `end`. A line read by a failed parse past that end is not its part. */
export function gluesOf(p: TokenCursor, glued: readonly GluedLine[], end: number, block: string, firstLine: number): Glue[] {
  return glued.filter(g => g.next < end).map(({ before, next }) => {
    let last = next;
    while (last + 1 < end && p.at(last + 1).t !== 'nl' && p.at(last + 1).t !== 'eof') last++;
    return { block, start: before.start, end: p.at(last).span.end, line: firstLine + p.at(next).span.line - 1, prevLine: firstLine + before.line - 1 };
  });
}

/**
 * An error where a newline was read as a space (#361) says so: the statement may have swallowed
 * what was meant as the next one, and `;` ends a statement explicitly.
 */
export function withGlueHint(d: Diagnostic, glues: readonly Glue[]): Diagnostic {
  if (d.severity !== 'error' || !d.span) return d;
  const span = d.span;
  const g = [...glues].reverse().find(g => g.block === span.block && span.start <= g.end && span.end >= g.start);
  return g ? { ...d, message: `${d.message} (line ${g.line} was read as a continuation of line ${g.prevLine}; end line ${g.prevLine} with ";" to start a new statement)` } : d;
}
