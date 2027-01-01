import type { ControlContext } from './control-context.js';
import type { ConstantControlValueFn, Directive, DirectiveBaseContext, Session } from './directive-context.js';
import type { DisabledConditions } from './input-disabled.js';
import { numberProperties, textBoxProperties, type InputBinding } from './input-element.js';
import { readBoxFormat } from './input-format.js';
import { inputMarkup, type InputView } from './input-markup.js';
import { elementStep, readRange, startProblem } from './input-range.js';
import { noInputMessage, readWidget, type ControlAttributes, type NumberInput } from './input-target.js';
import { createTextBoxReader, type TextInput } from './input-text.js';
import type { SharedRanges } from './shared-ranges.js';

/** Document-owned state shared with checkbox/choice validation and disabled-condition analysis (#775). */
export type InputContext = Pick<ControlContext,
  'program' | 'textInputs' | 'arrayInputNames' | 'controlName' | 'showError' | 'brokenNote' | 'applyProps' | 'setControl'> & DirectiveBaseContext & {
  session: Session;
  locale: string | undefined;
  controlInputs: ReadonlySet<string>;
  sharedRanges: SharedRanges;
  /** The inputs that have a checkbox so far. */
  toggleNames: ReadonlySet<string>;
  toggleRangeError: string;
  constantControlValue: ConstantControlValueFn;
  disabledConditions: DisabledConditions;
};

/** The label beside the control, and its name for a screen reader, which needs none if it reads the label. */
type ControlNames = { label: string | undefined; ariaLabel: string | undefined };

/** One renderer per document, since the text boxes share a limit. It renders :edit, :slider and the older :input. */
export function createInputRenderer(ctx: InputContext): (
  node: Directive, attrs: ControlAttributes, accessibleLabel?: string, visibleLabel?: string
) => void {
  const { program, textInputs, controlName, showError, brokenNote, applyProps, setControl, session, locale, toggleNames,
    toggleRangeError, constantControlValue, sharedRanges, disabledConditions, at, report, isVisible } = ctx;
  const readTextBox = createTextBoxReader(session);

  function input(node: Directive, attrs: ControlAttributes, accessibleLabel?: string, visibleLabel?: string): void {
    const name = controlName(node);
    const names = controlNames(name, attrs, accessibleLabel, visibleLabel);
    const text = textInputs.get(name);
    if (text) return textBox(node, attrs, text, names);
    const number = program.inputs.find(def => def.name === name);
    if (number) return numberControl(node, attrs, number, names);
    if (!brokenNote(node, name)) showError(node, noInputMessage(name, ctx));
  }

  function textBox(node: Directive, attrs: ControlAttributes, def: TextInput, { label, ariaLabel }: ControlNames): void {
    const box = readTextBox(node.name, attrs, def);
    if ('problem' in box) return showError(node, box.problem);
    const properties = textBoxProperties(box.value, bindingOf(node, def.name, ariaLabel));
    place(node, attrs, { name: def.name, widget: 'text', label, properties, output: undefined });
  }

  /** A number box or a slider. The order of the checks decides which problem the author sees first. */
  function numberControl(node: Directive, attrs: ControlAttributes, def: NumberInput, { label, ariaLabel }: ControlNames): void {
    const { name } = def;
    const fail = (message: string) => showError(node, message);
    const widget = readWidget(attrs.widget, node.name, def);
    if (typeof widget !== 'string') return fail(widget.problem);
    const range = readRange(attrs, widget, def, constantControlValue);
    if (typeof range === 'string') return fail(range);
    const conflict = sharedRanges.conflict(name, range);
    if (conflict) return fail(conflict);
    const current = session.get(name);
    const start = current?.kind === 'value' ? current.value : def.default;
    const boxSpec = widget === 'number' && node.name === 'edit' ? attrs.format : undefined;
    const problem = startProblem(name, start, range, !!boxSpec);
    if (problem) return fail(problem);
    const format = boxSpec ? readBoxFormat(boxSpec, name, start, range.step, locale) : undefined;
    if (typeof format === 'string') return fail(format);
    const step = elementStep(widget, start, range);
    // A box with format= steps by 1 in the page without step=, but takes any number, so it isn't binary then.
    const binary = range.lo === 0 && range.hi === 1 && step === 1;
    if (toggleNames.has(name) && !binary) return fail(toggleRangeError);
    const properties = numberProperties({ widget, start, range, step, format }, bindingOf(node, name, ariaLabel));
    // The author can hide the slider's own number (output=none) to show it their own way. The older :input has no output=.
    const output = widget === 'slider' && !(node.name === 'slider' && attrs.output === 'none') ? { value: start, format: attrs.format ?? undefined } : undefined;
    if (place(node, attrs, { name, widget, label, properties, output })) sharedRanges.add(name, range, binary, node.position?.start.line);
  }

  const bindingOf = (node: Directive, name: string, ariaLabel: string | undefined): InputBinding => ({ name, action: applyProps(node), ariaLabel });

  /** Puts a checked control on the page. Its disabled condition is the last thing that can have a problem; then there is a note instead. */
  function place(node: Directive, attrs: ControlAttributes, view: Omit<InputView, 'disabled' | 'notes' | 'locale'>): boolean {
    const disabled = disabledConditions.read(node, view.name, isVisible(node));
    if (typeof disabled === 'string') {
      showError(node, disabled);
      return false;
    }
    if (disabled?.problem) report({ message: disabled.problem, severity: 'error' }, at(node));
    setControl(node, inputMarkup({ ...view, disabled, notes: node.name === 'edit' ? attrs : {}, locale }));
    return true;
  }

  return input;
}

function controlNames(name: string, attrs: ControlAttributes, accessibleLabel: string | undefined, visibleLabel: string | undefined): ControlNames {
  // A slider's live output must not become part of its accessible name.
  if (visibleLabel) return { label: visibleLabel, ariaLabel: visibleLabel };
  // Only the older :input has label=: its brackets name the input.
  const label = accessibleLabel === undefined ? attrs.label ?? undefined : undefined;
  return { label, ariaLabel: label ? undefined : accessibleLabel ?? name };
}
