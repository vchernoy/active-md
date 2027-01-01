import { canonicalStructuredInputs, inputMembers, type InputValue, type Program, type Session } from '@vchernoy/calc';
import { outsideOptions } from './selection-values.js';
import { outsideControl } from './control-values.js';
import type { DocumentControls } from './document-controls.js';

/** Set the host's `initialInputs` that fit the model and the rendered controls; returns the names it accepted. */
export function applyInitialInputs(
  session: Session,
  program: Program,
  { controls, arrayControls, textArrays }: DocumentControls,
  initialInputs: ReadonlyMap<string, InputValue> | undefined,
  excludedSeeds?: ReadonlySet<string>,
): Set<string> {
  // Initialize before exposing the session or refreshing views. Iterate declared inputs,
  // not an unbounded host snapshot; include inputs that have no rendered controls.
  const initialAccepted = new Set<string>();
  session.batch(() => {
    for (const { name } of program.inputs) {
      // A mounted group's seed lives only in its snapshot; the document keeps the authored default.
      if (excludedSeeds?.has(name)) continue;
      const value = initialInputs?.get(name);
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      if ((controls.get(name) ?? []).some(input => outsideControl(input, value))) continue;
      if (!session.set(name, value)) initialAccepted.add(name);
    }
    for (const { name } of program.textInputs ?? []) {
      const value = initialInputs?.get(name);
      if (typeof value === 'string' && !session.set(name, value)) initialAccepted.add(name);
    }
    // Validate all structured overrides against their final shared member budget. Apply
    // shrinking values first, including arrays nested inside records, to avoid transient overflow.
    if (initialInputs && (program.arrayInputs?.length || program.recordInputs?.length)) {
      const accepted = canonicalStructuredInputs(program, initialInputs, (name, value) =>
        !(arrayControls.get(name) ?? []).some(group => outsideOptions(group, value, textArrays.has(name))));
      const defaults = session.allInputValues();
      const order = [...accepted].map(([name, value]) => ({
        name, value, delta: inputMembers(value) - inputMembers(defaults.get(name)!),
      })).sort((a, b) => a.delta - b.delta);
      for (const { name, value } of order) if (!session.set(name, value)) initialAccepted.add(name);
    }
  });
  return initialAccepted;
}
