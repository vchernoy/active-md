import { stillPlain, type CodeBlock } from './highlight-blocks.js';
import type { HighlightBudget } from './highlight-budget.js';
import type { HighlightReply } from './highlight-exchange.js';
import { validHighlightSegments, type HighlightSegment } from './highlight-protocol.js';

/** The colors in a reply, if the block is unchanged and the reply is valid for its text. Otherwise it stays plain. */
export function segmentsFor(block: CodeBlock, reply: HighlightReply): HighlightSegment[] | undefined {
  return stillPlain(block) && reply.ready === undefined && validHighlightSegments(reply.segments, block.source)
    ? reply.segments : undefined;
}

/**
 * The exact text and selection remain authoritative; do not replace a user's ongoing selection.
 * Returns whether the block was colored.
 */
export function color(code: Element, segments: readonly HighlightSegment[]): boolean {
  const doc = code.ownerDocument;
  const selection = doc.getSelection();
  if (selection) {
    for (let i = 0; i < selection.rangeCount; i++) {
      if (selection.getRangeAt(i).intersectsNode(code)) return false;
    }
  }
  const result = doc.createDocumentFragment();
  for (const [role, value] of segments) {
    if (role === null) result.append(doc.createTextNode(value));
    else {
      const span = doc.createElement('span');
      span.className = 'active-code-' + role; // validated fixed palette; never HTML/CSS from a reply
      span.textContent = value;
      result.append(span);
    }
  }
  code.replaceChildren(result);
  return true;
}

/** Colors the block as the reply says, within the budget. Returns false if the page has no room for its nodes. */
export function applyReply(block: CodeBlock, reply: HighlightReply, budget: Pick<HighlightBudget, 'hasRoom' | 'spendNodes'>): boolean {
  const segments = segmentsFor(block, reply);
  if (!segments) return true;
  // A text for each segment, and a span around it if it has a role.
  const nodes = segments.reduce((n, [role]) => n + (role === null ? 1 : 2), 0);
  if (!budget.hasRoom(nodes)) return false;
  if (color(block.code, segments)) budget.spendNodes(nodes);
  return true;
}
