import type { CodeBlock } from './highlight-blocks.js';

/** The blocks of a long document that were not sent yet, and which of them are near the viewport. */
export type WaitingBlocks = {
  isEmpty(): boolean;
  /** A block came near the viewport or left it. Blocks that no longer wait are ignored. */
  moved(code: Element, near: boolean): void;
  /** The first one near the viewport, in document order. Blocks before it that can't be colored any more are dropped. */
  next(): CodeBlock | undefined;
  /** The block is being sent: it leaves the list, so it is never tried again. */
  take(block: CodeBlock): void;
  /** The wait for its reply is over, so it no longer matters where the block is. */
  release(block: CodeBlock): void;
  clear(): void;
};

export type WaitingBlocksDeps = {
  /** Whether the block may still be colored. */
  usable(block: CodeBlock): boolean;
  /** Stop watching where this block is. */
  forget(code: Element): void;
};

export function createWaitingBlocks(blocks: readonly CodeBlock[], { usable, forget }: WaitingBlocksDeps): WaitingBlocks {
  const waiting = new Map(blocks.map(block => [block.code, block]));
  const near = new Set<Element>();
  const take = ({ code }: CodeBlock) => {
    waiting.delete(code);
    near.delete(code);
  };
  return {
    isEmpty: () => !waiting.size,
    moved: (code, isNear) => {
      if (!isNear) near.delete(code);
      else if (waiting.has(code)) near.add(code);
    },
    next: () => {
      // Original document order is stable even if observer entries arrive in a different order.
      for (const block of waiting.values()) {
        if (!near.has(block.code)) continue;
        if (usable(block)) return block;
        take(block);
        forget(block.code);
      }
      return undefined;
    },
    take,
    release: ({ code }) => forget(code),
    clear: () => { waiting.clear(); near.clear(); },
  };
}
