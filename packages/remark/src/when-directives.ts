import type { Paragraph, Parent } from 'mdast';
import type { ContainerDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import type { Directive, DirectiveBaseContext, Session } from './directive-context.js';
import { labelSource } from './plugin-helpers.js';

/** Visibility, expression and deferred-update state remains shared with document traversal (#775). */
export type WhenContext = DirectiveBaseContext & {
  file: VFile;
  session: Session;
  ancestors: WeakMap<object, ContainerDirective[]>;
  visible: WeakMap<object, boolean>;
  whenExpressions: Map<ContainerDirective, string>;
  omitted: { parent: Parent; node: ContainerDirective }[];
  conditionErrors: { parent: Parent; node: Directive; error: Paragraph }[];
};

/** One renderer per document preserves condition IDs, including statically omitted conditions. */
export function createWhenRenderer(ctx: WhenContext): (node: ContainerDirective, parent: Parent) => void {
  const { file, session, ancestors, visible, whenExpressions, omitted, conditionErrors,
    at, report, isVisible } = ctx;
  let whenId = 0;

  return function renderWhen(node: ContainerDirective, parent: Parent): void {
    const label = node.children[0];
    const expr = label?.type === 'paragraph' && label.data?.directiveLabel ? labelSource(label, file).trim() : '';
    if (label?.type === 'paragraph' && label.data?.directiveLabel) node.children.shift();
    whenExpressions.set(node, expr);
    const id = String(++whenId);
    const disabled = (ancestors.get(node)?.length ?? 0) >= 8;
    const allowed = isVisible(node) && !disabled;
    const c = !disabled ? session.compile(expr, 'when') : undefined;
    const r = allowed ? c?.evaluate() : undefined;
    const problem = allowed ? c?.diagnostics[0]?.message ?? (r?.kind === 'error' ? r.message : undefined) : undefined;
    if (problem) report({ message: `in :::when[${expr}]: ${problem}`, severity: 'error' }, at(node));
    const shown = allowed && r?.kind === 'value' && r.value !== 0;
    visible.set(node, shown);
    node.data = { hName: 'div', hProperties: { dataActiveWhen: expr, dataActiveWhenId: id, ...(c?.constant !== undefined ? { dataActiveWhenConstant: String(c.constant) } : {}), ...(disabled ? { dataActiveWhenDisabled: 'true' } : {}), hidden: !shown } };
    const error: Paragraph = { type: 'paragraph', data: { hName: 'span', hProperties: { dataActiveWhenError: id, className: ['active-condition-error'], hidden: !problem }, hChildren: [{ type: 'text', value: problem ? `⚠ ${problem}` : '' }] }, children: [] };
    if (c?.constant === 0 && !c.diagnostics.length) omitted.push({ parent, node });
    else conditionErrors.push({ parent, node, error });
    return undefined;
  };
}
