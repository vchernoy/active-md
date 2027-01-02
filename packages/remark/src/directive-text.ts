import type { ListItem, Paragraph, Parent, Root, RootContent } from 'mdast';
import type { AttributeBlock } from './attribute-blocks.js';

/** A piece of the source in which a directive, or its attributes, may not have been read as the author meant. */
export type DirectiveText = {
  /** As written in the source, except that the label of a parsed directive is blank. */
  text: string;
  /** Where `text` starts in the source. */
  start: number;
  /** The attribute block at the start of `text`, when it belongs to the directive before the text. */
  detached?: AttributeBlock;
  /** If a line on which a block can start begins in the text: where the first one begins in the source. */
  firstLine?: number;
};

type Child = RootContent & { attributes?: Record<string, unknown> | null };

/**
 * Calls `check` with every piece of the document that can hold a failed directive, in document order: text that the
 * parser left literal, and the first line of each directive that has attributes. Link titles and URLs, inline math, code
 * and HTML are not text nodes, so they are never included.
 */
export function visitDirectiveText(tree: Root, source: string, check: (found: DirectiveText) => void): void {
  const visit = (parent: Parent, container?: Parent): void => {
    const children = parent.children as Child[];
    for (const [index, node] of children.entries()) {
      const found = node.type === 'text'
        ? literalText(node, children[index - 1], parent, container, source)
        : directiveLine(node, source);
      if (found) check(found);
      // Link text (and autolink URLs) is never where a directive's attributes went wrong.
      if (node.type === 'link' || node.type === 'linkReference') continue;
      if ('children' in node) visit(node as Parent, parent);
    }
  };
  visit(tree);
}

function literalText(node: Child, previous: Child | undefined, parent: Parent, container: Parent | undefined, source: string): DirectiveText | undefined {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) return undefined;
  const text = source.slice(start, end);
  const found: DirectiveText = { text, start };
  const detached = detachedBlock(text, start, previous);
  if (detached) found.detached = detached;
  // The label of a container is a paragraph too, but no block starts in it.
  if (parent.type === 'paragraph' && !(parent as Paragraph).data?.directiveLabel) {
    const newline = text.indexOf('\n');
    if (startsLine(previous, parent, container, source[start - 1])) found.firstLine = start;
    else if (newline >= 0) found.firstLine = start + newline + 1;
  }
  return found;
}

/** Whether a block could start where a text in a paragraph starts. `previous` is the node before it, `before` the character. */
export function startsLine(previous: RootContent | undefined, paragraph: Parent, container: Parent | undefined, before: string | undefined): boolean {
  return previous ? previous.type === 'break' : !followsCheckbox(paragraph, container, before);
}

/** `- [ ] text`: the checkbox is taken out of the paragraph, and no block starts after it on its line. */
function followsCheckbox(paragraph: Parent, container: Parent | undefined, before: string | undefined): boolean {
  return container?.type === 'listItem' && typeof (container as ListItem).checked === 'boolean'
    && container.children.find(child => child.type === 'paragraph') === paragraph && before !== '\n';
}

/** `:slider[S]{input=x max=a * 2}`: the directive parsed without its attributes, which follow as text. */
function detachedBlock(text: string, start: number, previous: Child | undefined): AttributeBlock | undefined {
  if (!previous || !text.startsWith('{') || (previous.type !== 'textDirective' && previous.type !== 'leafDirective')) return undefined;
  if (previous.position?.end.offset !== start || hasKeys(previous.attributes) || !/^[A-Za-z]/.test(previous.name)) return undefined;
  const close = text.indexOf('}');
  const newline = text.indexOf('\n');
  if (close < 0 || (newline >= 0 && newline < close)) return undefined;
  return { body: text.slice(1, close), at: start + 1 };
}

/**
 * A directive that parsed can still have split a value into boolean attributes (`{value=a - b}` gives value=a, -, b), so
 * its own attribute block, which is on its first line, is checked too.
 */
function directiveLine(node: Child, source: string): DirectiveText | undefined {
  if (node.type !== 'textDirective' && node.type !== 'leafDirective' && node.type !== 'containerDirective') return undefined;
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined || !hasKeys(node.attributes)) return undefined;
  let text = source.slice(start, end);
  const newline = text.indexOf('\n');
  if (newline >= 0) text = text.slice(0, newline);
  // Blank the label: directives inside it are checked on their own, and must not be reported twice.
  const label = node.type === 'containerDirective'
    ? (node.children[0]?.type === 'paragraph' && node.children[0].data?.directiveLabel ? node.children[0].children : [])
    : node.children;
  const from = label[0]?.position?.start.offset;
  const to = label[label.length - 1]?.position?.end.offset;
  if (from !== undefined && to !== undefined && to - start <= text.length) {
    text = text.slice(0, from - start) + ' '.repeat(to - from) + text.slice(to - start);
  }
  return { text, start };
}

function hasKeys(attributes: Record<string, unknown> | null | undefined): boolean {
  if (!attributes) return false;
  for (const key in attributes) if (Object.hasOwn(attributes, key)) return true;
  return false;
}
