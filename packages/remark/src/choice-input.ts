import type { Program } from '@vchernoy/calc';
import { choosesSeveral, type ChoiceKind } from './choice-attributes.js';
import type { NumberInput } from './input-target.js';
import type { TextInput } from './input-text.js';

export type ArrayInput = NonNullable<Program['arrayInputs']>[number];
/** What a control with options can edit. */
export type ChoiceInput = NumberInput | TextInput | ArrayInput;
type Inputs = {
  program: Pick<Program, 'inputs' | 'arrayInputs' | 'stringArrays'>;
  textInputs: ReadonlyMap<string, TextInput>;
};

const named = <T extends { name: string }>(inputs: readonly T[] | undefined, name: string): T | undefined => inputs?.find(input => input.name === name);

/** The input called `name`, if this kind of control can edit it: an array for several values, or else a number or a string. */
export function findChoiceInput(kind: ChoiceKind, name: string, { program, textInputs }: Inputs): ChoiceInput | undefined {
  return choosesSeveral(kind) ? named(program.arrayInputs, name) : textInputs.get(name) ?? named(program.inputs, name);
}

/** Why findChoiceInput finds nothing: `name` is another kind of input, or none. */
export function noChoiceInputMessage(kind: ChoiceKind, name: string, { program, textInputs }: Inputs): string {
  if (!choosesSeveral(kind)) {
    if (named(program.arrayInputs, name)) return `"${name}" is an array input; a ${kind} edits one ${program.stringArrays?.has(name) ? 'string' : 'number'}, so use :::checkbox`;
    return `${kind} input= must name a declared calc input`;
  }
  const control = kind === 'checkbox' ? 'checkbox group' : kind;
  if (named(program.inputs, name)) return `"${name}" is a number input; a ${control} needs an array input, such as input ${name} = []`;
  if (textInputs.has(name)) return `"${name}" is a string input; a ${control} needs an array input, so use :::radio or :::select for one string`;
  return `${kind} input= must name a calc array input, such as input extras = []`;
}
