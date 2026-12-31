import { inputMembers, sameInput, writeFields } from './record-input.js';
import type { ArrayInput, FieldType, InputArray, InputRecord, InputValue, Program, RecordInput } from './types.js';

/** The current values of a session's inputs. It stores what it is given: callers validate first. */
export type InputStore = {
  /** Numeric and text inputs. */
  readonly scalars: ReadonlyMap<string, number | string>;
  /** Array inputs (#86) as canonical frozen arrays, and the array fields of record inputs by their dotted names. */
  readonly arrays: ReadonlyMap<string, InputArray>;
  /** The number and text fields of record inputs, by their dotted names. */
  readonly fields: ReadonlyMap<string, number | string>;
  /** Every input, in the order they are validated and reported: numeric, text, arrays, records. */
  names(): ReadonlySet<string>;
  /** The type an input takes; undefined for any other name. */
  type(name: string): FieldType | undefined;
  /** The declaration of an array or record input. */
  structured(name: string): ArrayInput | RecordInput | undefined;
  /** The current value of an array or record input. */
  current(name: string): InputArray | InputRecord | undefined;
  /** Every numeric input. A new map each call. */
  numbers(): Map<string, number>;
  /** Every input, whole. A new map each call. */
  all(): Map<string, InputValue>;
  /** How many array members all inputs hold together. */
  members(): number;
  /**
   * Store an input's value and add the names whose value changed to `dirty`: the input, or a record's changed fields.
   * With `keepEqualRecord`, a record equal to the current one is left alone, though it may differ in the sign of a zero.
   */
  write(name: string, value: InputValue, dirty: Set<string>, keepEqualRecord: boolean): void;
  /** Put every default back, in the same way. */
  reset(dirty: Set<string>): void;
};

export function createInputStore(program: Program): InputStore {
  const textInputs = new Map(program.textInputs?.map(i => [i.name, i]));
  const scalars = new Map<string, number | string>([...program.inputs, ...textInputs.values()].map(i => [i.name, i.default]));
  const arrayInputs = new Map((program.arrayInputs ?? []).map(i => [i.name, i] as const));
  const arrays = new Map<string, InputArray>((program.arrayInputs ?? []).map(i => [i.name, i.default]));
  const recordInputs = new Map((program.recordInputs ?? []).map(i => [i.name, i] as const));
  const records = new Map<string, InputRecord>();
  const fields = new Map<string, number | string>();
  const storeRecord = (name: string, value: InputRecord, dirty?: Set<string>) => {
    records.set(name, value);
    writeFields(name, value, fields, arrays, dirty);
  };
  for (const i of recordInputs.values()) storeRecord(i.name, i.default);
  const defaults = [...arrayInputs.values(), ...recordInputs.values()].reduce((total, i) => total + inputMembers(i.default), 0);
  let members = defaults;
  let names: ReadonlySet<string> | undefined;
  const structured = (name: string) => arrayInputs.get(name) ?? recordInputs.get(name);
  const current = (name: string) => arrayInputs.has(name) ? arrays.get(name) : records.get(name);

  return {
    scalars, arrays, fields, structured, current,
    names: () => names ??= new Set([...scalars.keys(), ...arrayInputs.keys(), ...recordInputs.keys()]),
    type: name => {
      if (scalars.has(name)) return textInputs.has(name) ? 'string' : 'number';
      return recordInputs.get(name)?.shape ?? (arrayInputs.has(name) ? arrayInputs.get(name)!.type ?? 'array' : undefined);
    },
    numbers: () => new Map(program.inputs.map(i => [i.name, scalars.get(i.name) as number])),
    // Array-valued record leaves live alongside document arrays for reads only.
    all: () => new Map<string, InputValue>([...scalars,
      ...[...arrayInputs.keys()].map(name => [name, arrays.get(name)!] as const), ...records]),
    members: () => members,
    write: (name, value, dirty, keepEqualRecord) => {
      if (typeof value !== 'object') {
        if (Object.is(scalars.get(name), value)) return;
        scalars.set(name, value);
        dirty.add(name);
        return;
      }
      const before = current(name)!;
      const isArray = arrayInputs.has(name);
      if ((isArray || keepEqualRecord) && sameInput(before, value)) return;
      members += inputMembers(value) - inputMembers(before);
      if (isArray) {
        arrays.set(name, value as InputArray);
        dirty.add(name);
      } else storeRecord(name, value as InputRecord, dirty);
    },
    reset: dirty => {
      for (const i of [...program.inputs, ...textInputs.values()]) if (!Object.is(scalars.get(i.name), i.default)) { scalars.set(i.name, i.default); dirty.add(i.name); }
      members = defaults;
      for (const i of recordInputs.values()) storeRecord(i.name, i.default, dirty);
      for (const i of arrayInputs.values()) {
        if (sameInput(arrays.get(i.name)!, i.default)) continue;
        arrays.set(i.name, i.default);
        dirty.add(i.name);
      }
    },
  };
}

/** A problem with the value of input `name`, naming the input unless the problem starts with its name or a path in it: `"p"`, `"p.t"`, `"p[0]"` (#671). */
export const naming = (name: string, problem: string): string =>
  ['"', '.', '['].some(end => problem.startsWith(`"${name}${end}`)) ? problem : `${name}: ${problem}`;
