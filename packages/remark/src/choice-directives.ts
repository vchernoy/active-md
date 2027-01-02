import type { ContainerDirective } from 'mdast-util-directive';
import { readChoiceControl } from './choice-attributes.js';
import { domainGap, optionsProblem } from './choice-check.js';
import { findChoiceInput, noChoiceInputMessage } from './choice-input.js';
import { choiceMarkup } from './choice-markup.js';
import type { ChoiceOptions } from './choice-options.js';
import { allowedValues } from './choice-values.js';
import type { ControlContext } from './control-context.js';
import type { DirectiveBaseContext, NodePosition } from './directive-context.js';
import type { SharedChoices } from './shared-choices.js';

export type ChoiceContext = Pick<ControlContext,
  'program' | 'textInputs' | 'actionKeys' | 'controlName' | 'showError' | 'brokenNote' | 'applyProps' | 'setControl'> & Pick<DirectiveBaseContext, 'at' | 'report'> & {
  titleOf: (node: ContainerDirective) => string;
  choiceOptions: ChoiceOptions;
  sharedChoices: SharedChoices;
};

/** One renderer per document. It renders :::radio, :::select and :::checkbox. */
export function createChoiceRenderer(ctx: ChoiceContext): (node: ContainerDirective) => void {
  const { actionKeys, controlName, showError, brokenNote, titleOf, choiceOptions, sharedChoices, applyProps, setControl, at, report } = ctx;

  // The order of the checks decides which problem the author sees first. Reading the title and the options counts toward
  // limits of the page, so neither is read after an earlier problem.
  return function choice(node: ContainerDirective): void {
    // A problem in one option is reported at its line; the control shows it in its own place.
    const fail = (message: string, where: NodePosition = node) => { showError(node, message, where); node.children = []; };
    const control = readChoiceControl(node.name, node.attributes ?? {}, actionKeys);
    if ('problem' in control) return fail(control.problem);
    const { kind } = control, name = controlName(node);
    const input = findChoiceInput(kind, name, ctx);
    if (!input) {
      if (!brokenNote(node, name)) fail(noChoiceInputMessage(kind, name, ctx));
      return;
    }
    const title = titleOf(node);
    if (!title) return fail(`${kind} needs a nonempty bracket label`);
    const allowed = allowedValues(kind, input);
    if ('problem' in allowed) return fail(allowed.problem);
    const options = choiceOptions(node, kind, allowed.strings, allowed.constraint, allowed.members);
    if (!options) return;
    if ('problem' in options) return fail(options.problem, options.where);
    const wrong = optionsProblem(kind, name, options, allowed);
    if (wrong) return fail(wrong.problem, wrong.where);
    const values = new Set(options.map(option => option.value));
    const conflict = sharedChoices.conflict(kind, name, values);
    if (conflict) return fail(conflict);
    sharedChoices.add(kind, name, values);
    const gap = domainGap(kind, name, options, allowed.members);
    if (gap) report({ message: gap, severity: 'warning' }, at(node));

    const markup = choiceMarkup({ ...control, name, title, options, chosen: allowed.defaults, action: applyProps(node) });
    node.children = [];
    // A fieldset is a block of its own. A select gets its own paragraph, as other controls on their own line do.
    if (markup.tagName === 'fieldset') node.data = { hName: 'fieldset', hProperties: markup.properties, hChildren: markup.children };
    else setControl(node, markup);
  };
}
