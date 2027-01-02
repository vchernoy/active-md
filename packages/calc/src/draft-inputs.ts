import { inputMembers } from './record-input.js';
import { MAX_ARRAY_INPUT_TOTAL, type ArrayInput, type InputValue, type RecordInput } from './types.js';

/** The inputs of a program that is being made that a host sets as a whole, arrays and records, and the room for the members of their arrays. */
export type DraftInputs = {
  readonly arrayInputs: readonly ArrayInput[];
  readonly recordInputs: readonly RecordInput[];
  /** True when the arrays in `value` still fit the limit for all inputs of the document. */
  hasRoomFor(value: InputValue): boolean;
  add(input: ArrayInput | RecordInput): void;
};

export function createDraftInputs(): DraftInputs {
  const arrayInputs: ArrayInput[] = [];
  const recordInputs: RecordInput[] = [];
  let members = 0;
  return {
    arrayInputs, recordInputs,
    hasRoomFor: value => members + inputMembers(value) <= MAX_ARRAY_INPUT_TOTAL,
    add(input) {
      members += inputMembers(input.default);
      if ('shape' in input) recordInputs.push(input); else arrayInputs.push(input);
    },
  };
}
