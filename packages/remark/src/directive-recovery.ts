import type { Paragraph, Parent, RootContent } from 'mdast';
import type { ContainerDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import type { AtFn, Directive, ReportFn } from './directive-context.js';
import { warnUnknownDirective } from './directive-warnings.js';
import { labelSource, sourceOf } from './plugin-helpers.js';

const ELSE_NAMES = new Set(['else', 'elif', 'elseif', 'otherwise']);

/** Recovery shares original source positions, condition expressions and diagnostics with traversal (#775). */
export type DirectiveRecoveryContext = {
  file: VFile;
  whenExpressions: ReadonlyMap<ContainerDirective, string>;
  at: AtFn;
  report: ReportFn;
};

export function createDirectiveRecovery(ctx: DirectiveRecoveryContext) {
  const { file, whenExpressions, at, report } = ctx;

  function recoverDirective(node: Directive, parent: Parent, index: number): number {
    if (node.name === 'radio' && node.type !== 'containerDirective') {
      report({ message: `${node.name} controls need the :::${node.name} container form with ::option children`, severity: 'warning' }, at(node));
    } else if (node.type === 'containerDirective' && ELSE_NAMES.has(node.name)) {
      // There is no :::else (#635): say so instead of leaving its fences on the page as text.
      const previous = parent.children.slice(0, index).reverse().find(sibling => sibling.type !== 'html');
      const condition = previous?.type === 'containerDirective' && previous.name === 'when' ? whenExpressions.get(previous) : undefined;
      // `:::elif[c]` keeps its own condition: the block it meant is `not (previous) and (c)`.
      const label = node.children[0]?.type === 'paragraph' && node.children[0].data?.directiveLabel ? labelSource(node.children[0], file).trim() : '';
      const negated = `not (${condition ?? 'condition'})`;
      const example = `:::when[${label ? `${negated} and (${label})` : negated}]`;
      report({ message: `there is no :::${node.name}; add a second :::when with the negated condition, such as ${example}`, severity: 'warning' }, at(node));
    } else {
      warnUnknownDirective(node, file, (message, place) => report({ message, severity: 'warning' }, place));
    }
    // Anything else (":30" in "10:30" is not a directive, but "Note:this" is) goes back to its source text.
    return restoreSource(node, parent, index);
  }

  function restoreSource(node: Directive, parent: Parent, index: number): number {
    const source = sourceOf(node, file);
    const text: RootContent = { type: 'text', value: source };
    const replacement = node.type === 'textDirective' ? text : ({ type: 'paragraph', children: [{ type: 'text', value: source }] } satisfies Paragraph);
    parent.children.splice(index, 1, replacement as never);
    return index + 1;
  }

  return { recoverDirective, restoreSource };
}
