import type { Paragraph, Parent } from 'mdast';
import type { ContainerDirective } from 'mdast-util-directive';
import type { DocumentIndex } from './document-index.js';

/**
 * The :::when blocks of one document while it is rendered: which are shown now, what their conditions are, and the
 * changes to the tree that wait until every node is checked. Later passes look for nodes by identity and by place, so
 * nothing may move before them.
 */
export function createConditions({ enclosing }: Pick<DocumentIndex, 'enclosing'>) {
  const shown = new WeakMap<object, boolean>();
  const expressions = new Map<ContainerDirective, string>();
  const omitted: { parent: Parent; node: ContainerDirective }[] = [];
  const notes: { parent: Parent; node: ContainerDirective; note: Paragraph }[] = [];

  return {
    /** How many :::when blocks are around a node. */
    depth: (node: object): number => enclosing(node).length,
    /** True if every block around the node is shown. A block that isn't rendered yet counts as hidden. */
    isVisible: (node: object): boolean => enclosing(node).every(block => shown.get(block) === true),
    /** The condition of a block that is already rendered. */
    expressionOf: (node: ContainerDirective): string | undefined => expressions.get(node),

    setExpression(node: ContainerDirective, expression: string): void { expressions.set(node, expression); },
    setShown(node: ContainerDirective, isShown: boolean): void { shown.set(node, isShown); },

    /** The condition is always false, so the block leaves the page for good. */
    omit(parent: Parent, node: ContainerDirective): void { omitted.push({ parent, node }); },
    /** Puts the block's error note before it. */
    addNote(parent: Parent, node: ContainerDirective, note: Paragraph): void { notes.push({ parent, node, note }); },

    insertNotes(): void {
      for (const { parent, node, note } of notes) parent.children.splice(parent.children.indexOf(node), 0, note);
    },
    removeOmitted(): void {
      for (const { parent, node } of omitted) {
        const index = parent.children.indexOf(node);
        if (index >= 0) parent.children.splice(index, 1);
      }
    },
  };
}

export type Conditions = ReturnType<typeof createConditions>;
