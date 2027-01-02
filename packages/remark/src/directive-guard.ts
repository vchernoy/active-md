import type { Construct, Context } from './micromark-constructs.js';
import type { NestedLines } from './nested-lines.js';
import { MAX_MARKDOWN_DEPTH, type TooDeep } from './nesting-limit.js';

/** The lines of a container's content. In column 1 nothing of the last line was read: it follows the container. */
const contentLines = (start: { line: number }, end: { line: number; column: number }) =>
  ({ first: start.line + 1, last: end.column > 1 ? end.line : end.line - 1 });

/**
 * The construct of a `:::` container, which refuses those that are too deep. Its lines are parsed as a document of
 * their own, once it is complete. `:name` and `::name` stay as they are: they hold no lines.
 */
export function guardDirective(construct: Construct, linesOf: (context: Context) => NestedLines, tooDeep: TooDeep): Construct {
  if (!construct.concrete) return construct;
  const { tokenize } = construct;
  return {
    ...construct,
    tokenize(effects, ok, nok) {
      const at = this.now();
      const lines = linesOf(this);
      const { depth } = lines.at(at.line);
      // As if it interrupted a paragraph, which stops after the opening line.
      if (depth >= MAX_MARKDOWN_DEPTH)
        return tokenize.call(Object.assign(Object.create(this) as Context, { interrupt: true }), effects, code => { tooDeep.add(at); return nok(code); }, nok);
      const { interrupt } = this;
      return tokenize.call(this, effects, code => {
        if (!interrupt) {
          const { first, last } = contentLines(at, this.now());
          lines.contain(first, last, depth);
        }
        return ok(code);
      }, nok);
    },
  };
}
