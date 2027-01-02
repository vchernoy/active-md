import { guardContainer } from './container-guard.js';
import { guardDirective } from './directive-guard.js';
import { constructsOf, type Construct, type Extension, type Parser } from './micromark-constructs.js';
import { NestedLines } from './nested-lines.js';
import type { TooDeep } from './nesting-limit.js';

const COLON = 58;
/** Characters that can start a container: `*`, `+`, `-`, digits, `>` and `[` (a footnote). */
const CONTAINER_CODES = [42, 43, 45, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 62, 91];

/**
 * A parser's extensions for one parse, with guards that refuse containers deeper than the limit while they are read,
 * where the parser knows what is a marker and what is code or text, so nothing is guessed from the source.
 */
export function guardedExtensions(extensions: readonly Extension[], tooDeep: TooDeep): Extension[] {
  const parses = new WeakMap<Parser, NestedLines>();

  /**
   * The lines of a parse. The first call, for the first container of either kind, also replaces the parser's quotes,
   * lists and footnotes with guarded ones: an extension can add to them, but not replace them.
   */
  const linesOf = ({ parser }: { parser: Parser }): NestedLines => {
    let lines = parses.get(parser);
    if (!lines) {
      const added = lines = new NestedLines();
      parses.set(parser, lines);
      parser.constructs.document = Object.fromEntries(Object.entries(parser.constructs.document).map(([code, entry]) =>
        [code, constructsOf(entry).filter(c => c !== install).map(c => guardContainer(c, added, tooDeep))]));
    }
    return lines;
  };

  /** Stands before the containers until the first one is read, and then reads it with the guards. */
  const install: Construct = {
    tokenize(effects, ok, nok) {
      linesOf(this);
      return effects.attempt(this.parser.constructs.document, ok, nok);
    },
  };

  const guarded = extensions.map((extension): Extension => {
    const colon = extension.flow?.[COLON];
    return colon ? { ...extension, flow: { ...extension.flow, [COLON]: constructsOf(colon).map(c => guardDirective(c, linesOf, tooDeep)) } } : extension;
  });
  return [...guarded, { document: Object.fromEntries(CONTAINER_CODES.map(code => [code, install])) }];
}
