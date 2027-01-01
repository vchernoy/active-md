import { naming, type InputStore } from './input-store.js';
import { canonicalStructuredInput, checkInputValue } from './input-values.js';
import { inputMembers } from './record-input.js';
import { MAX_ARRAY_INPUT_TOTAL, type InputValue, type Program } from './types.js';

/** A host's check of an input's canonical value: the problem, if there is one. */
export type ValidateInput = (name: string, value: InputValue) => string | undefined;

/**
 * Changes of inputs that are stored together or not at all. Canonical copies are staged against the current inputs;
 * nothing changes until `commit`, and an action may replace its tentative source edit.
 */
export type InputTransaction = {
  /** The values staged so far. */
  readonly pending: ReadonlyMap<string, InputValue>;
  /** Stage a value for a declared input; returns why it is refused. */
  stage(name: string, value: InputValue): string | undefined;
  /**
   * With distinct names, whether the staged values alone hold more members than a document may. This rejects an
   * impossibly large patch early, but not a grow/shrink transaction that fits at the end.
   */
  overflows(): boolean;
  /** Store everything and add the changed names to `dirty`; or store nothing and return why. */
  commit(dirty: Set<string>, validateAll?: ValidateInput): string | undefined;
};

/** Why inputs with too many array members are refused. */
export const CAPACITY_PROBLEM = `array inputs can hold at most ${MAX_ARRAY_INPUT_TOTAL} values in one document`;

/** `validate` sees each value as it is staged. `keepEqualRecords` is `InputStore.write`'s `keepEqualRecord`. */
export function createTransaction(program: Program, inputs: InputStore, options: { validate?: ValidateInput | undefined; keepEqualRecords: boolean }): InputTransaction {
  const pending = new Map<string, InputValue>();
  // How many members the inputs gain, not how many they will have: reading a host's value can run its code (a Proxy),
  // and that may write another input before this one is stored.
  let growth = 0;
  let stagedMembers = 0;
  return {
    pending,
    stage: (name, value) => {
      const input = inputs.structured(name);
      if (input) {
        const next = canonicalStructuredInput(input, value);
        if (typeof next === 'string') return next;
        value = next;
        const previous = pending.get(name);
        const members = inputMembers(next);
        const priorMembers = inputMembers(previous ?? inputs.current(name)!);
        growth += members - priorMembers;
        stagedMembers += members - (previous === undefined ? 0 : priorMembers);
      } else {
        const problem = checkInputValue(program, name, value);
        if (problem) return problem;
      }
      pending.set(name, value);
      return options.validate?.(name, value);
    },
    overflows: () => stagedMembers > MAX_ARRAY_INPUT_TOTAL,
    commit: (dirty, validateAll) => {
      if (inputs.members() + growth > MAX_ARRAY_INPUT_TOTAL) return CAPACITY_PROBLEM;
      // The complete frozen patch is valid before any host callback sees it.
      if (validateAll) for (const [name, value] of pending) {
        const problem = validateAll(name, value);
        if (problem !== undefined) return naming(name, problem);
      }
      for (const [name, value] of pending) inputs.write(name, value, dirty, options.keepEqualRecords);
      return undefined;
    },
  };
}
