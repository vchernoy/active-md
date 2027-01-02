import type { Nodes, Paragraph, Parent, Root, Text } from 'mdast';
import { MAX_MARKDOWN_DEPTH, type Point, type TooDeep } from './nesting-limit.js';

/** Parents inside a line of text. Paragraphs, headings and table cells hold them, but add no level of their own. */
const INLINE = new Set(['emphasis', 'strong', 'delete', 'link', 'linkReference', 'textDirective']);
const CONTAINERS = new Set(['blockquote', 'listItem', 'footnoteDefinition', 'containerDirective', 'leafDirective']);

/** A node's source as text: in the line that it was in, or as a paragraph in place of a block. */
function asText({ type, position }: Nodes, source: string): Text | Paragraph {
  const place = position ? { position } : {};
  const text: Text = { type: 'text', value: position ? source.slice(position.start.offset, position.end.offset) : '', ...place };
  return INLINE.has(type) ? text : { type: 'paragraph', children: [text], ...place };
}

/** Replaces what nests deeper than {@link MAX_MARKDOWN_DEPTH} with its source as text. Doesn't recurse. */
export function flattenNesting(tree: Root, source: string, tooDeep: TooDeep): void {
  const open: { parent: Parent; depth: number }[] = [{ parent: tree, depth: 0 }];
  for (let next = open.pop(); next; next = open.pop()) {
    const { parent, depth } = next;
    parent.children.forEach((node: Nodes, i) => {
      if (!('children' in node)) return;
      const level = depth + (INLINE.has(node.type) || CONTAINERS.has(node.type) ? 1 : 0);
      if (level <= MAX_MARKDOWN_DEPTH) { open.push({ parent: node, depth: level }); return; }
      parent.children[i] = asText(node, source);
      if (node.position) tooDeep.add(node.position.start as Point);
    });
  }
}
