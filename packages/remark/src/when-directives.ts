import type { Paragraph, Parent } from 'mdast';
import type { ContainerDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import type { Conditions } from './conditions.js';
import type { DirectiveBaseContext, Session } from './directive-context.js';
import { MAX_WHEN_DEPTH } from './document-index.js';
import { labelSource } from './plugin-helpers.js';

/** Visibility, expressions and deferred changes belong to `conditions`, which document traversal shares (#775). */
export type WhenContext = DirectiveBaseContext & {
  file: VFile;
  session: Session;
  conditions: Conditions;
};

/** One renderer per document preserves condition IDs, including statically omitted conditions. */
export function createWhenRenderer(ctx: WhenContext): (node: ContainerDirective, parent: Parent) => void {
  const { file, session, conditions, at, report, isVisible } = ctx;
  let whenId = 0;

  return function renderWhen(node: ContainerDirective, parent: Parent): void {
    const label = node.children[0];
    const expr = label?.type === 'paragraph' && label.data?.directiveLabel ? labelSource(label, file).trim() : '';
    if (label?.type === 'paragraph' && label.data?.directiveLabel) node.children.shift();
    conditions.setExpression(node, expr);
    const id = String(++whenId);
    const disabled = conditions.depth(node) >= MAX_WHEN_DEPTH;
    const allowed = isVisible(node) && !disabled;
    const c = !disabled ? session.compile(expr, 'when') : undefined;
    const r = allowed ? c?.evaluate() : undefined;
    const problem = allowed ? c?.diagnostics[0]?.message ?? (r?.kind === 'error' ? r.message : undefined) : undefined;
    if (problem) report({ message: `in :::when[${expr}]: ${problem}`, severity: 'error' }, at(node));
    const shown = allowed && r?.kind === 'value' && r.value !== 0;
    conditions.setShown(node, shown);
    node.data = { hName: 'div', hProperties: { dataActiveWhen: expr, dataActiveWhenId: id, ...(c?.constant !== undefined ? { dataActiveWhenConstant: String(c.constant) } : {}), ...(disabled ? { dataActiveWhenDisabled: 'true' } : {}), hidden: !shown } };
    const error: Paragraph = { type: 'paragraph', data: { hName: 'span', hProperties: { dataActiveWhenError: id, className: ['active-condition-error'], hidden: !problem }, hChildren: [{ type: 'text', value: problem ? `⚠ ${problem}` : '' }] }, children: [] };
    if (c?.constant === 0 && !c.diagnostics.length) conditions.omit(parent, node);
    else conditions.addNote(parent, node, error);
    return undefined;
  };
}
