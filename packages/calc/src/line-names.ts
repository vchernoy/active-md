import type { Span } from './types.js';

/** How a message names another line of the document (#772): "line 7", or the host module the line belongs to (#783). */

/** The document line where each block's text starts, for the blocks whose host gave one (#286). */
export type BlockLines = ReadonlyMap<string, number> & { readonly modules?: ReadonlyMap<string, string> };
/**
 * "line 7", as a message at `from` names the line of `at` (#772): the document's line when the host gave the
 * block's, or "module rates" when `at` belongs to a host-supplied module and `from` is outside it (#783).
 * Otherwise the line counts from 1 in its block, and the block is named unless the message is about it.
 */
export function lineName(at: Span, from: Span, lines: BlockLines): string {
  const moduleName = lines.modules?.get(at.block);
  if (moduleName !== undefined) return at.block === from.block ? `line ${at.line}` : `module ${moduleName}`;
  const first = lines.get(at.block);
  if (first !== undefined) return `line ${first + at.line - 1}`;
  return `line ${at.line}${at.block === from.block ? '' : ` of block ${at.block}`}`;
}
const entersModule = (at: Span, from: Span, lines: BlockLines): boolean => at.block !== from.block && !!lines.modules?.has(at.block);
/** "in module rates" when crossing from the document into a host module (#783), otherwise "on line 7". */
export const linePlace = (at: Span, from: Span, lines: BlockLines): string =>
  `${entersModule(at, from, lines) ? 'in' : 'on'} ${lineName(at, from, lines)}`;
/** " (line 7)" or " (in module rates)" after a statement about `at`; nothing in a compiled expression (no `lines`). */
export const lineNote = (at: Span, from: Span, lines: BlockLines | undefined): string =>
  (lines ? ` (${entersModule(at, from, lines) ? 'in ' : ''}${lineName(at, from, lines)})` : '');
