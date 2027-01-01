import type { Parent, Root, RootContent } from 'mdast';
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive';
import { isControl } from './control-nodes.js';
import type { Directive, NodeProblem } from './directive-context.js';

/** How deep :::when blocks may nest. */
export const MAX_WHEN_DEPTH = 8;

/** The directives that whole-document checks need, in document order, and what encloses each node. */
export type DocumentIndex = {
  whens: readonly ContainerDirective[];
  controls: readonly Directive[];
  answers: readonly TextDirective[];
  submits: readonly LeafDirective[];
  /** :::when blocks that nest too deep. */
  problems: readonly NodeProblem[];
  /** The :::when blocks around a node, outermost first; none for a node that was added later. */
  enclosing: (node: object) => readonly ContainerDirective[];
  /** True inside a :::question; the question node itself is not its own content. */
  inQuestion: (node: object) => boolean;
};

const NO_BLOCKS: readonly ContainerDirective[] = [];

/** Indexes the tree as the author wrote it: rendering replaces nodes and takes them out. */
export function indexDocument(tree: Root): DocumentIndex {
  const whens: ContainerDirective[] = [];
  const controls: Directive[] = [];
  const answers: TextDirective[] = [];
  const submits: LeafDirective[] = [];
  const problems: NodeProblem[] = [];
  const enclosing = new WeakMap<object, readonly ContainerDirective[]>();
  const questionContent = new WeakSet<object>();

  const visit = (parent: Parent, blocks: readonly ContainerDirective[], inQuestion: boolean): void => {
    for (const node of parent.children as RootContent[]) {
      enclosing.set(node, blocks);
      if (inQuestion) questionContent.add(node);
      if (isControl(node)) controls.push(node as Directive);
      if (node.type === 'textDirective' && node.name === 'answer') answers.push(node);
      if (node.type === 'leafDirective' && node.name === 'quiz-submit') submits.push(node);
      const when = node.type === 'containerDirective' && node.name === 'when' ? node : undefined;
      if (when) whens.push(when);
      if (when && blocks.length >= MAX_WHEN_DEPTH) problems.push({ message: `when nesting exceeds the depth limit (${MAX_WHEN_DEPTH})`, node });
      if ('children' in node) {
        visit(node as Parent, when ? [...blocks, when] : blocks, inQuestion || (node.type === 'containerDirective' && node.name === 'question'));
      }
    }
  };
  visit(tree, NO_BLOCKS, false);

  return {
    whens, controls, answers, submits, problems,
    enclosing: node => enclosing.get(node) ?? NO_BLOCKS,
    inQuestion: node => questionContent.has(node),
  };
}
