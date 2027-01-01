import type { Span } from '@vchernoy/calc';
import type { Code, Root } from 'mdast';
import type { NodeProblem, Place } from './directive-context.js';
import { walk } from './plugin-helpers.js';

/** `line`: the document line where the block's text starts (after the opening fence). */
export type CalcBlock = { id: string; text: string; line?: number };

/** Blocks are numbered by position. The runtime gives the same IDs to the blocks it finds on the page. */
export const calcId = (index: number): string => `calc-${index + 1}`;

export type CalcBlocks = {
  blocks: CalcBlock[];
  /** Blocks that Calc doesn't read, because of where they are. */
  problems: NodeProblem[];
  /** Where a span of one of these blocks is in the document; undefined for another block. */
  placeOf: (span: Pick<Span, 'block' | 'line' | 'column'>) => Place;
};

export type CalcBlockOptions = {
  /** The document's text. Positions come from it, because Markdown has already removed indentation and "> ". */
  source: string;
  /** How many blocks come before the page's own. */
  before: number;
  isConditional: (node: Code) => boolean;
  /** Leave the blocks in the tree, as ordinary `language-calc` code. */
  keep: boolean;
};

/** Collects the ```calc blocks of a page, and takes them out of the tree. */
export function takeCalcBlocks(tree: Root, { source, before, isConditional, keep }: CalcBlockOptions): CalcBlocks {
  const blocks: CalcBlock[] = [];
  const problems: NodeProblem[] = [];
  /** Per block: its first line, and the number of source characters that Markdown removed before each line. */
  const origins = new Map<string, { first: number; removed: number[] }>();
  const sourceLines = source.split(/\r?\n/);
  walk(tree, (node, parent, index) => {
    if (node.type !== 'code' || node.lang !== 'calc') return undefined;
    if (isConditional(node)) {
      problems.push({ message: "calc blocks can't be inside :::when; definitions are global, use if()", node });
      parent.children.splice(index, 1);
      return index;
    }
    const id = calcId(before + blocks.length);
    // The block's text starts on the line after the opening fence.
    const first = (node.position?.start.line ?? 1) + 1;
    blocks.push({ id, text: node.value, line: first });
    const removed = node.value.split('\n').map((text, i) => {
      const line = sourceLines[first - 1 + i] ?? '';
      return text && line.endsWith(text) ? line.length - text.length : 0;
    });
    origins.set(id, { first, removed });
    if (keep) return undefined;
    parent.children.splice(index, 1);
    return index;
  });
  return {
    blocks,
    problems,
    placeOf: span => {
      const origin = origins.get(span.block);
      return origin && { line: origin.first + span.line - 1, column: span.column + (origin.removed[span.line - 1] ?? 0) };
    },
  };
}
