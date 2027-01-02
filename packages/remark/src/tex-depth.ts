import { isDoubtful, isOpenVerb, texReader, type TexPiece } from './tex-source.js';

/**
 * The deepest group nesting a formula may have (#243). KaTeX parses groups recursively with no
 * limit of its own: `\frac{` nested about 600 levels deep overflows the stack in Node, and about
 * 300 on half the stack, so the depth at which it fails depends on the browser. Real formulas
 * rarely nest more than 15 levels; 100 keeps a wide margin and makes the outcome the same everywhere.
 * The depth is counted from the source; nesting that macros could build while rendering is not seen
 * here, which is why formulas that define macros are refused (`texMacro` in tex-commands.ts, #250).
 */
export const MAX_TEX_DEPTH = 100;

/** The positioned message for a formula deeper than {@link MAX_TEX_DEPTH}. */
export const TEX_TOO_DEEP = `formula nests groups more than ${MAX_TEX_DEPTH} levels deep, so it is shown as source`;

/** The warning for a formula that is within the limit now but would pass it for some values. */
export const TEX_MAY_BE_TOO_DEEP = `formula nests groups close to ${MAX_TEX_DEPTH} levels deep; for some values (such as negative numbers) it passes that and is shown as source`;

/** A value whose substitution nests deepest: `{\TextOrMath{-1\times 10^{21}}{\left(…\right)}}` before `^`. */
export const DEEPEST_TEX_VALUE = -1e21;

/**
 * How deeply a formula's groups nest: `{…}`, `\left…\right` and `\begin…\end`. Escaped braces
 * (`\{`) don't count, nor do `\leftarrow` or `\rightarrow`, nor what is in a comment or a `\verb`.
 * Unbalanced closers stop at 0. Where KaTeX may take text for literal that is read here (`isDoubtful`), the next line
 * starts with the deeper of both readings, so the depth is never too low. Linear time.
 */
export function texDepth(tex: string): number {
  const read = texReader(tex);
  let depth = 0, max = 0;
  /** The depth at the end of this line if a part of it is literal after all, and whether the next line can be so too. */
  let skipped = 0, goesOn = false;
  for (let at = 0; at < tex.length;) {
    const piece = read(at);
    if (opensGroup(piece)) max = Math.max(max, ++depth);
    else if (closesGroup(piece)) depth = Math.max(0, depth - 1);
    else if (isDoubtful(piece)) {
      skipped = Math.max(skipped, depth);
      goesOn ||= isOpenVerb(piece);
    } else if (piece.kind === 'character' && piece.text === '\n') {
      depth = Math.max(depth, skipped);
      skipped = goesOn ? depth : 0;
      goesOn = false;
    }
    at = piece.end;
  }
  return max;
}

const opensGroup = ({ kind, text }: TexPiece): boolean =>
  kind === 'character' ? text === '{' : kind === 'command' && (text === 'left' || text === 'begin');

const closesGroup = ({ kind, text }: TexPiece): boolean =>
  kind === 'character' ? text === '}' : kind === 'command' && (text === 'right' || text === 'end');
