import type { Parent, Root, RootContent } from 'mdast';
import { startsLine } from './directive-text.js';
import type { SourcePlace } from './source-places.js';

/** A part of the source, as offsets. `opensBlock`: a block can start where it does, also after the mark of a list or a footnote. */
export type ProseSpan = { start: number; end: number; opensBlock: boolean };
/** A text that a reader reads as it is. */
export type ProseText = {
  /** As the page shows it, without the escapes and the spaces at the ends of lines that are in the source. */
  value: string;
  place: SourcePlace;
  /** Where it is in the source. Undefined in emphasis, where a misplaced directive isn't looked for, and for a text that a plugin made. */
  span: ProseSpan | undefined;
};

/** The containers that hold prose. What stands in the others is data, such as the lines of a chart. */
const PROSE_CONTAINERS = new Set([
  'when', 'details', 'note', 'tip', 'warning', 'danger', 'important', 'exercise', 'question', 'controls',
]);
/** Code, formulas and HTML are no prose, and the texts in a `:name` or `::name` belong to it. */
const NO_PROSE = new Set<RootContent['type']>(['code', 'inlineCode', 'math', 'inlineMath', 'textDirective', 'leafDirective', 'html']);

/** Every text of the prose, in document order, also in containers such as `:::note` or `:::when` (#771). */
export function proseTexts(tree: Root, source: string): Generator<ProseText> {
  return textsIn(tree, undefined, false, source);
}

function* textsIn(parent: Parent, container: Parent | undefined, inEmphasis: boolean, source: string): Generator<ProseText> {
  for (const [i, node] of parent.children.entries()) {
    if (!isProse(node)) continue;
    if (node.type === 'text' && node.position) {
      const { start: { line, column, offset: start }, end: { offset: end } } = node.position;
      const span = inEmphasis || start === undefined || end === undefined ? undefined
        : { start, end, opensBlock: parent.type === 'paragraph' && startsLine(parent.children[i - 1], parent, container, source[start - 1]) };
      yield { value: node.value, place: { line, column }, span };
    } else if ('children' in node) yield* textsIn(node, parent, inEmphasis || node.type === 'emphasis', source);
  }
}

const isProse = (node: RootContent): boolean => !NO_PROSE.has(node.type)
  && !(node.type === 'paragraph' && node.data?.directiveLabel === true)
  && (node.type !== 'containerDirective' || PROSE_CONTAINERS.has(node.name));
