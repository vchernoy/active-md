import type { InputValue, Program } from '@vchernoy/calc';
import { outsideOptions } from './selection-values.js';
import { isCheckboxGroup, isRadioGroup, isSelect, radioOptions, type ArrayControl, type Control } from './control-kinds.js';
import { outsideControl } from './control-values.js';

let nextRadioGroupId = 0;

/** The controls of a document by the input they edit. */
export type DocumentControls = {
  /** Every control of each number or text input: a number box and a slider may edit the same input and stay in sync. */
  controls: ReadonlyMap<string, Control[]>;
  /** Checkbox groups and multiple selects sharing an array input stay in sync. */
  arrayControls: ReadonlyMap<string, ArrayControl[]>;
  /** The inputs that take text, and the array inputs whose members are text. */
  textNames: ReadonlySet<string>;
  textArrays: ReadonlySet<string>;
  selectionInputs: ReadonlyMap<string, NonNullable<Program['arrayInputs']>[number]>;
};

/** Find the controls of the declared inputs. `assignRadioNames`: also give each radio group a name of its own. */
export function collectDocumentControls(doc: HTMLElement, program: Program, assignRadioNames: boolean): DocumentControls {
  // HTML exposes every option as text. Only the Calc declaration decides how to decode it.
  const textNames = new Set((program.textInputs ?? []).map(input => input.name));
  const inputNames = new Set([...program.inputs.map(input => input.name), ...textNames]);
  const textArrays = new Set((program.arrayInputs ?? []).filter(input => input.type === 'strings').map(input => input.name));
  const selectionInputs = new Map((program.arrayInputs ?? [])
    .filter(input => !input.type || input.type === 'array' || input.type === 'strings')
    .map(input => [input.name, input]));
  const controls = new Map<string, Control[]>();
  const arrayControls = new Map<string, ArrayControl[]>();
  for (const input of doc.querySelectorAll<Control>('input[data-active-input], select[data-active-input], fieldset[data-active-input]')) {
    const name = input.dataset.activeInput ?? '';
    if (isCheckboxGroup(input) || (isSelect(input) && input.multiple)) {
      if (selectionInputs.has(name)) arrayControls.set(name, [...(arrayControls.get(name) ?? []), input]);
      continue;
    }
    if (!inputNames.has(name)) continue;
    if (assignRadioNames && isRadioGroup(input)) {
      // Names are assigned per instance so separately mounted copies never uncheck one another.
      let groupName: string;
      do { groupName = `active-radio-${++nextRadioGroupId}`; }
      while (input.ownerDocument.getElementsByName(groupName).length);
      for (const option of radioOptions(input)) option.name = groupName;
    }
    controls.set(name, [...(controls.get(name) ?? []), input]);
  }
  return { controls, arrayControls, textNames, textArrays, selectionInputs };
}

/**
 * Why the rendered controls of `name` don't offer this value, if so. Choices always restrict it; the bounds of number
 * boxes and sliders only with `checkBounds`.
 */
export function domainProblem({ controls, arrayControls, textArrays }: DocumentControls, name: string, value: InputValue, checkBounds = false): string | undefined {
  // Checkbox options are the domain of an array input in this mounted session (#86).
  for (const group of arrayControls.get(name) ?? []) {
    const problem = outsideOptions(group, value, textArrays.has(name));
    if (problem) return problem;
  }
  if (typeof value === 'number' || typeof value === 'string') for (const input of controls.get(name) ?? []) {
    if (checkBounds || typeof value === 'string' || isSelect(input) || isRadioGroup(input) || input.type === 'checkbox') {
      const problem = outsideControl(input, value);
      if (problem) return problem;
    }
  }
}
