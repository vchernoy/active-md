import { CODE_HIGHLIGHT_LIMITS as LIMITS, VIEWPORT_HIGHLIGHT_LIMITS as VIEWPORT } from '@vchernoy/remark-active/highlight';

/** What a long document has used of its limits. Nothing is given back, also for a block that stays plain. */
export type HighlightBudget = {
  /** Whether the source of a block of this size may still be sent. */
  admits(bytes: number): boolean;
  /** The source of a block is sent. */
  spendAttempt(bytes: number): void;
  /** Whether a block may still put this many nodes on the page. */
  hasRoom(nodes: number): boolean;
  spendNodes(nodes: number): void;
  /** A burst starts. Returns how many milliseconds it may take. */
  startBurst(): number;
  /** The burst has ended, after this many milliseconds. */
  endBurst(ms: number): void;
  /** No other block may be sent, also in a burst that has started. */
  workSpent(): boolean;
  /** No other burst may start. */
  spent(): boolean;
};

export function createHighlightBudget(): HighlightBudget {
  let attempts = 0, bytes = 0, nodes = 0, bursts = 0, activeMs = 0;
  const workSpent = () => attempts >= VIEWPORT.attempts || bytes >= VIEWPORT.bytes || nodes >= VIEWPORT.domNodes;
  return {
    admits: size => bytes + size <= VIEWPORT.bytes,
    spendAttempt: size => { attempts++; bytes += size; },
    hasRoom: added => nodes + added <= VIEWPORT.domNodes,
    spendNodes: added => { nodes += added; },
    startBurst: () => { bursts++; return Math.min(LIMITS.documentMs, VIEWPORT.activeMs - activeMs); },
    endBurst: ms => { activeMs += ms; },
    workSpent,
    spent: () => workSpent() || bursts >= VIEWPORT.bursts || activeMs >= VIEWPORT.activeMs,
  };
}
