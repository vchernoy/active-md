import type { QuizNode } from './quiz-directives.js';

/**
 * Stands for the exact `:::when` blocks around a node: two nodes have the same blocks around them if this is the same
 * object. It says nothing else about them, so a deep document costs no copies of its ancestors.
 */
export type WhenChain = object;

/**
 * Visits every node in source order, with the blocks around it. What `visit` returns for a node is the `inside` of its
 * children. There is no recursion: a document can be deeper than the stack of calls.
 */
export function walkWithConditions<T>(root: QuizNode, visit: (node: QuizNode, whens: WhenChain, inside: T | undefined) => T | undefined): void {
  const stack: { node: QuizNode; whens: WhenChain; inside: T | undefined }[] = [{ node: root, whens: {}, inside: undefined }];
  while (stack.length) {
    const frame = stack.pop()!;
    const { node } = frame;
    const whens = node.type === 'containerDirective' && node.name === 'when' ? {} : frame.whens;
    const inside = visit(node, whens, frame.inside);
    const children = node.children ?? [];
    for (let i = children.length - 1; i >= 0; i--) stack.push({ node: children[i]!, whens, inside });
  }
}
