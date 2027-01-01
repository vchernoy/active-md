import type { RootContent } from 'mdast';
import type { VFile } from 'vfile';
import type { Directive } from './directive-context.js';
import { labelSource } from './plugin-helpers.js';

// What the directive of a control says about it, read from the node alone.

/** A control with a list of options: :::select, :::radio or :::checkbox. */
export const isChoice = (node: { type: string; name?: string }): boolean =>
  node.type === 'containerDirective' && (node.name === 'select' || node.name === 'radio' || node.name === 'checkbox');

/** A control that binds an array input to a set of options: :::checkbox or :::select{multiple}. */
export const isSelection = (node: Directive): boolean => node.type === 'containerDirective'
  && (node.name === 'checkbox' || (node.name === 'select' && node.attributes?.multiple !== undefined));

/** Any directive that an author writes as a control, in a form that can become one. */
export const isControl = (node: RootContent): boolean => isChoice(node)
  || (node.type === 'textDirective' && node.name === 'input')
  || ((node.type === 'textDirective' || node.type === 'leafDirective') && (node.name === 'edit' || node.name === 'slider' || node.name === 'checkbox'));

/** True after the walk if the directive became a control; one with an error became a note. */
export const isRenderedControl = (node: Directive): boolean => node.data?.hName === 'label' || node.data?.hName === 'fieldset'
  || (node.data?.hName === 'p' && (node.data.hProperties?.className as string[] | undefined)?.includes('active-control') === true);

/** The input that a control names: the label of :input, or input= on the others. */
export function controlName(node: Directive, file: VFile): string {
  return node.name === 'input' ? labelSource(node, file).trim() : (node.attributes?.input ?? '').trim();
}
