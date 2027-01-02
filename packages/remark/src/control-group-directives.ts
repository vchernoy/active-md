import type { ContainerDirective } from 'mdast-util-directive';
import type { ControlLabelFn, ShowErrorFn } from './directive-context.js';
import { SHAPE_ARGS } from './shape-sizes.js';

/** Document-owned callbacks retain label budgets and positioned diagnostics (#775). */
export type ControlGroupContext = {
  showError: ShowErrorFn;
  controlLabel: ControlLabelFn;
};

// Keep each group's rows in the walk so every binding retains its source position
// and participates in the :::when control checks.
export function renderControlGroup(node: ContainerDirective, ctx: ControlGroupContext): void {
  const toggles = node.name === 'checkboxes';
  const fail = (message: string) => { ctx.showError(node, message); node.children = []; };
  if (Object.keys(node.attributes ?? {}).length) return fail(toggles ? 'checkboxes takes no attributes; put input= on each ::checkbox' : 'controls takes no attributes');
  const label = node.children[0];
  const missing = `${node.name} needs a nonempty bracket label`;
  if (label?.type !== 'paragraph' || !label.data?.directiveLabel) return fail(missing);
  const title = ctx.controlLabel(label).trim();
  if (!title) return fail(missing);
  const children = node.children.slice(1);
  if (toggles) {
    if (!children.length || children.length > 256 || children.some(child => child.type !== 'leafDirective' || child.name !== 'checkbox'))
      return fail('checkboxes needs 1 to 256 ::checkbox[label]{input=name} children');
  } else {
    if (!children.length || children.length > 256) return fail('controls needs 1 to 256 rows');
    for (const child of children) {
      if (child.type === 'leafDirective' && ['edit', 'slider', 'checkbox'].includes(child.name)) continue;
      // Keep the ordinary chart/visual renderers and all of their own validation and limits.
      // A longer outer fence makes these direct children; never nest another controls group.
      if (child.type === 'containerDirective' && ['pie', 'bars', 'line', 'flow', 'numberline'].includes(child.name)) continue;
      if (child.type === 'leafDirective' && (['meter', 'grid'].includes(child.name) || Object.hasOwn(SHAPE_ARGS, child.name))) continue;
      if (child.type === 'paragraph') {
        // A native output is labelable. Only the original two-node result row becomes a label;
        // ordinary prose, emphasis, links and inline values remain paragraphs.
        const [text, result] = child.children;
        if (child.children.length === 2 && text?.type === 'text' && text.value.trim()
          && result?.type === 'textDirective' && result.name === 'value') {
          child.data = { hName: 'label', hProperties: { className: ['active-control', 'active-result'] } };
        } else if (child.children.length === 1 && text?.type === 'textDirective' && text.name === 'value') {
          return fail('controls needs a plain label before a standalone :value[expression]');
        }
        continue;
      }
      return fail('controls rows must be controls, labelled results, Markdown paragraphs or supported charts and visuals');
    }
  }
  label.children = [];
  label.data = { hName: 'legend', hChildren: [{ type: 'text', value: title }] };
  node.data = { hName: 'fieldset', hProperties: { className: [toggles ? 'active-input-toggles' : 'active-controls'] } };
}
