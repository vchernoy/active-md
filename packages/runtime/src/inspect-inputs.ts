import { createSession, withinPage, type InputValue, type Limits } from '@vchernoy/calc';
import { collectDocumentControls } from './document-controls.js';
import { findDoc, readDocumentProgram } from './document-program.js';
import { guardSet } from './guarded-session.js';
import { applyInitialInputs } from './initial-inputs.js';

export type InspectInputsOptions = {
  /** Locale for parsing and formatting defaults; should match the one used to render. */
  locale?: string;
  limits?: Limits;
  /** Candidate reader values validated against both the Calc model and rendered control domains. */
  initialInputs?: ReadonlyMap<string, InputValue>;
};

export type InspectedInputs = {
  /** Authored default values from the Calc program (numeric, text, array and record inputs). */
  defaults: ReadonlyMap<string, InputValue>;
  /** Values accepted by both the Calc model and rendered control domains after applying initialInputs. */
  values: ReadonlyMap<string, InputValue>;
  /** True when initialInputs was omitted, or when every entry matched an accepted value with no missing or extra keys. */
  accepted: boolean;
};

function sameInputValue(a: InputValue | undefined, b: InputValue | undefined): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return false;
  // Match the own data descriptors Calc validated; never invoke host getters or proxy get traps.
  try {
    const sameProperty = (key: string): boolean => {
      const left = Object.getOwnPropertyDescriptor(a, key), right = Object.getOwnPropertyDescriptor(b, key);
      return !!left && !!right && 'value' in left && 'value' in right
        && sameInputValue(left.value as InputValue, right.value as InputValue);
    };
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b)) return false;
      const left = Object.getOwnPropertyDescriptor(a, 'length'), right = Object.getOwnPropertyDescriptor(b, 'length');
      if (!left || !right || !('value' in left) || !('value' in right) || left.value !== right.value) return false;
      for (let i = 0; i < left.value; i++) if (!sameProperty(String(i))) return false;
      return true;
    }
    const keys = Object.keys(a);
    return keys.length === Reflect.ownKeys(b).length && keys.every(sameProperty);
  } catch {
    return false;
  }
}

/**
 * Inspect a rendered document's authored input defaults and optionally validate an `initialInputs`
 * snapshot against both the Calc model and rendered control domains.
 * Does not mutate the DOM, attach listeners, evaluate views, or load KaTeX.
 */
export function inspectInputs(root: HTMLElement, options: InspectInputsOptions = {}): InspectedInputs {
  return withinPage(options.limits, () => {
    const doc = findDoc(root);
    const { program } = readDocumentProgram(doc, options);
    const session = createSession(program, options.limits);
    const found = collectDocumentControls(doc, program, false);
    const defaults = session.allInputValues();
    if (!options.initialInputs) return { defaults, values: new Map(defaults), accepted: true };
    guardSet(session, found);
    const initialAccepted = applyInitialInputs(session, program, found, options.initialInputs);
    const values = session.allInputValues();
    const accepted = options.initialInputs.size === defaults.size
      && [...options.initialInputs].every(([name, expected]) => initialAccepted.has(name) && sameInputValue(values.get(name), expected));
    return { defaults, values, accepted };
  });
}
