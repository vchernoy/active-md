import { createLowlight } from 'lowlight';
import python from 'highlight.js/lib/languages/python';
import { CODE_HIGHLIGHT_LIMITS as LIMITS, highlightBytes } from '@vchernoy/remark-active/highlight';
import { validHighlightSegments, type HighlightRole, type HighlightSegment } from './highlight-protocol.js';

// No language detection, source-driven network requests or executable interpretation.
const lowlight = createLowlight({ python });
type TokenTree = ReturnType<typeof lowlight.highlight>;
type TokenNode = TokenTree | TokenTree['children'][number];
const classRoles = new Map<string, HighlightRole>([
  ['hljs-keyword', 'keyword'], ['hljs-string', 'string'], ['hljs-comment', 'comment'],
  ['hljs-number', 'number'], ['hljs-literal', 'literal'], ['hljs-title', 'title'],
  ['hljs-built_in', 'builtin'], ['hljs-meta', 'meta'], ['hljs-operator', 'operator'],
]);

/** Flatten only the bounded text/span tree, never construct HTML from the grammar output. */
function flatten(root: TokenTree, source: string): HighlightSegment[] | null {
  if (root.type !== 'root' || !Array.isArray(root.children)) return null;
  const pending: { node: TokenNode; role: HighlightRole | null; depth: number }[] = [{ node: root, role: null, depth: 0 }];
  const segments: HighlightSegment[] = [];
  let visited = 0, chars = 0;
  while (pending.length) {
    const item = pending.pop()!;
    const { node, depth } = item;
    let { role } = item;
    if (++visited > LIMITS.nodes || depth > LIMITS.depth) return null;
    if (node.type === 'text') {
      if (typeof node.value !== 'string' || (chars += node.value.length) > source.length) return null;
      if (node.value.length) {
        const last = segments.at(-1);
        if (last && last[0] === role) last[1] += node.value;
        else segments.push([role, node.value]);
      }
      continue;
    }
    if (node.type === 'element') {
      const classes = node.properties?.className;
      if (node.tagName !== 'span' || !node.properties || Object.keys(node.properties).some(k => k !== 'className') ||
        !Array.isArray(classes) || classes.length > 8 || classes.some(k => typeof k !== 'string' || k.length > 64)) return null;
      for (const cls of classes) { if (typeof cls === 'string') role = classRoles.get(cls) ?? role; }
    } else if (node.type !== 'root') return null;
    if (!Array.isArray(node.children) || node.children.length > LIMITS.nodes - visited - pending.length) return null;
    for (let i = node.children.length - 1; i >= 0; i--) pending.push({ node: node.children[i]!, role, depth: depth + 1 });
  }
  return validHighlightSegments(segments, source) ? segments : null;
}

/** Worker message handler. Import/use only inside the host's dedicated local Worker entry point. */
export function pythonHighlightReply(data: unknown): { id: number; segments: HighlightSegment[] | null; ready?: true } | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const { id, source, ready } = data as { id?: unknown; source?: unknown; ready?: unknown };
  // A control exchange confirms the fixed module (and its grammar) has loaded, without
  // admitting any source to the tokenizer. Never overload a source request or response id.
  if (id === 0 && ready === true && source === undefined) return { id: 0, segments: null, ready: true };
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 || id > LIMITS.blocks ||
    ready !== undefined || typeof source !== 'string' || highlightBytes(source) === undefined) return undefined;
  let segments: HighlightSegment[] | null = null;
  // This regex work is isolated in the worker but cannot enforce a hard heap ceiling.
  try { segments = flatten(lowlight.highlight('python', source), source); } catch { /* keep plaintext */ }
  return { id, segments };
}
