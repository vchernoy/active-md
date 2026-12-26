import { setextUnderline } from 'micromark-core-commonmark';
import type { Processor } from 'unified';

/* The parts of micromark's extension interface used here. */
type Event = ['enter' | 'exit', { type: string }, unknown];
type Resolve = (events: Event[], context: unknown) => Event[];

const DASH = 45;
const EQUALS = 61;

const core = setextUnderline as unknown as { resolveTo: Resolve };

/**
 * The parser's setext headings (`===` or `---` under a line), in time that doesn't grow with the document (#678).
 * The parser turns the paragraph into a heading by rebuilding the list of everything read so far, so a page of such
 * headings took time that grew with the square of its length. Its resolver reads and changes nothing before the
 * paragraph, so it is given only the events from there on. The tree is the same.
 *
 * The package is asked for by a range, not a pin, so that an install gives this the copy that micromark itself uses,
 * and its headings are never replaced by those of another version.
 */
const construct = {
  ...setextUnderline,
  resolveTo: ((events, context) => {
    let start = events.length - 1;
    while (start > 0 && !(events[start]![0] === 'enter' && events[start]![1].type === 'content')) start--;
    for (const event of core.resolveTo(events.splice(start), context)) events.push(event);
    return events;
  }) satisfies Resolve,
};

/**
 * Tried before the parser's own construct, which it replaces wherever a heading is found. A later extension's
 * constructs are tried first, so this one goes first in the list: those of other plugins keep their precedence.
 */
export function fasterSetextHeadings(processor: Processor): void {
  const data = processor.data() as { micromarkExtensions?: unknown[] };
  data.micromarkExtensions = [{ flow: { [DASH]: construct, [EQUALS]: construct } }, ...(data.micromarkExtensions ?? [])];
}
