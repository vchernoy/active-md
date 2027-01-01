import type { Paragraph } from 'mdast';
import type { ContainerDirective } from 'mdast-util-directive';

/** The containers that are callouts, with the title each has when the author gives none. */
export const CALLOUTS: Readonly<Record<string, string>> = {
  note: 'Note', tip: 'Tip', warning: 'Warning', danger: 'Danger', important: 'Important', exercise: 'Exercise',
};

/** Callouts and details retain the document's title registry and original phrasing nodes (#775). */
export type ContainerContext = { titles: Readonly<Record<string, string>> };

export function renderContainer(node: ContainerDirective, ctx: ContainerContext): void {
  const { titles: CALLOUTS } = ctx;
  const first = node.children[0];
  let title: Paragraph['children'] | undefined;
  if (first?.type === 'paragraph' && first.data && (first.data as { directiveLabel?: boolean }).directiveLabel) {
    // Keep original phrasing nodes/positions so math and live bindings use the
    // ordinary traversal and retain their enclosing when visibility checks.
    title = first.children;
    node.children.shift();
  }
  if (node.name === 'details') {
    node.children.unshift({ type: 'paragraph', data: { hName: 'summary' }, children: title ?? [{ type: 'text', value: 'Details' }] });
    node.data = { hName: 'details' };
    return;
  }
  node.children.unshift({ type: 'paragraph', data: { hProperties: { className: ['callout-title'] } }, children: title ?? [{ type: 'text', value: CALLOUTS[node.name]! }] });
  node.data = { hName: 'aside', hProperties: { className: ['callout', `callout-${node.name}`], role: 'note' } };
}
