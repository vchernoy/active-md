import type { Parent } from 'mdast';
import type { AtFn, ReportFn } from './directive-context.js';
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive';
import { domainGap, domainProblem } from './choice-check.js';
import type { ControlContext } from './control-context.js';
import type { SharedChoices } from './shared-choices.js';
import type { SharedRanges } from './shared-ranges.js';

/** Numeric checkboxes retain the document-owned peer validation state and callbacks (#775). */
export type CheckboxContext = Pick<ControlContext,
  'program' | 'textInputs' | 'inputNames' | 'arrayInputNames' | 'actionKeys' | 'controlName' | 'showError' | 'brokenNote' |
  'controlLabel' | 'applyProps'> & {
  sharedChoices: Pick<SharedChoices, 'toggleConflict'>;
  sharedRanges: Pick<SharedRanges, 'get'>;
  toggleNames: Set<string>;
  toggleRangeError: string;
  stringToggle: (name: string) => string;
  at: AtFn;
  report: ReportFn;
  restoreSource: (node: TextDirective | LeafDirective, parent: Parent, index: number) => number;
};

export function renderCheckbox(node: TextDirective | LeafDirective, ctx: CheckboxContext): void {
  const { program, textInputs, actionKeys, controlName, showError, brokenNote, controlLabel,
    applyProps, sharedChoices, sharedRanges, toggleNames, toggleRangeError, stringToggle, at, report } = ctx;
  const name = controlName(node);
  const fail = (message: string) => { showError(node, message); node.children = []; };
  const def = program.inputs.find(input => input.name === name);
  if (!def && brokenNote(node, name)) return;
  if (!def) return fail(textInputs.has(name) ? stringToggle(name) : 'checkbox input= must name a declared numeric calc input');
  if (Object.keys(node.attributes ?? {}).some(key => key !== 'input' && !actionKeys.includes(key))) return fail('checkbox accepts only input=, apply=, require= and message=; defaults belong in calc');
  const title = controlLabel(node).trim();
  if (!title) return fail('checkbox needs a nonempty bracket label');
  if (def.default !== 0 && def.default !== 1) return fail('checkbox default must be 0 or 1');
  const offered = [0, 1].map(value => ({ value, node }));
  const outside = domainProblem('checkbox', name, offered, def.domain);
  if (outside) return fail(outside.problem);
  if (def.range && (def.range.min > 0 || def.range.max < 1)) return fail('checkbox input range must include both 0 and 1');
  const conflict = sharedChoices.toggleConflict(name);
  if (conflict) return fail(conflict);
  if (sharedRanges.get(name)?.binary === false) return fail(toggleRangeError);
  toggleNames.add(name);
  const gap = domainGap('checkbox', name, offered, def.domain);
  if (gap) report({ message: gap, severity: 'warning' }, at(node));
  node.children = [];
  node.data = { hName: 'label', hProperties: { className: ['active-toggle'] }, hChildren: [
    { type: 'element', tagName: 'input', properties: { type: 'checkbox', dataActiveInput: name, ...applyProps(node), checked: def.default === 1 }, children: [] },
    { type: 'text', value: title },
  ] };
}

/** Preserve source recovery's next-sibling index instead of revisiting the replacement text (#775). */
export function handleCheckbox(node: TextDirective | LeafDirective, parent: Parent, index: number, ctx: CheckboxContext): number | undefined {
  const { arrayInputNames, inputNames, controlName, report, at, restoreSource,
    brokenNote, textInputs, showError, stringToggle } = ctx;
  const grouped = node.type === 'leafDirective' && parent.type === 'containerDirective' && ['checkboxes', 'controls'].includes((parent as ContainerDirective).name);
  if (!grouped && arrayInputNames.has(controlName(node))) {
    report({ message: 'checkbox controls need the :::checkbox container form with ::option children', severity: 'warning' }, at(node));
    return restoreSource(node, parent, index);
  }
  if (node.type === 'textDirective' && !inputNames.has(controlName(node))) {
    if (brokenNote(node, controlName(node))) return undefined;
    if (textInputs.has(controlName(node))) { showError(node, stringToggle(controlName(node))); node.children = []; return undefined; }
    report({ message: 'checkbox input= must name a declared numeric calc input', severity: 'warning' }, at(node));
    return restoreSource(node, parent, index);
  }
  if (node.type === 'leafDirective' && !grouped) {
    report({ message: 'use :checkbox[label]{input=name} inline or place ::checkbox inside :::checkboxes', severity: 'warning' }, at(node));
    return restoreSource(node, parent, index);
  }
  renderCheckbox(node, ctx);
  return undefined;
}
