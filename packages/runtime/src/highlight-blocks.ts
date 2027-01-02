import { highlightBytes } from '@vchernoy/remark-active/highlight';

/** Only markers produced by the opt-in renderer may request the fixed Python grammar. */
const SELECTOR = 'pre > code[data-active-highlight="python"]';

/** A code block as it was found under `root`, with its only text node. */
export type CodeBlock = { root: ParentNode; code: Element; text: ChildNode; source: string; bytes: number };

const isPython = (code: Element): boolean => code.classList.contains('language-python') || code.classList.contains('language-py');

/** The marked blocks that may be colored, in document order, until `maxBlocks`. One that would exceed `maxBytes` is left out. */
export function findCodeBlocks(root: ParentNode, maxBlocks: number, maxBytes: number): { blocks: CodeBlock[]; bytes: number } {
  const blocks: CodeBlock[] = [];
  let bytes = 0;
  for (const code of root.querySelectorAll(SELECTOR)) {
    if (blocks.length >= maxBlocks) break;
    const text = code.firstChild;
    if (!code.isConnected || !text || text.nodeType !== 3 || code.childNodes.length !== 1) continue;
    if (!isPython(code)) continue;
    const source = text.nodeValue ?? '';
    const count = highlightBytes(source);
    if (count === undefined || bytes + count > maxBytes) continue;
    bytes += count;
    blocks.push({ root, code, text, source, bytes: count });
  }
  return { blocks, bytes };
}

/** Whether the page still shows the block as it was found. */
export function stillPlain({ root, code, text, source }: CodeBlock): boolean {
  return code.isConnected && root.contains(code) && code.firstChild === text && code.childNodes.length === 1 &&
    text.nodeValue === source && code.getAttribute('data-active-highlight') === 'python' && isPython(code);
}
