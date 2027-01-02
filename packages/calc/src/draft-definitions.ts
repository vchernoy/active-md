import type { Definition, Program, TextInput } from './types.js';

type ScalarInput = Extract<Definition, { kind: 'input' }>;

/** The definitions of a program that is being made: its numbers and strings, in document order. */
export type DraftDefinitions = {
  /** Those so far; the same list grows. */
  readonly all: readonly Definition[];
  /** Adds one and returns its position. `record`: the computed record that it is a field of. */
  add(definition: Definition, record?: string): number;
  /** All of them, and which are strings and inputs. Call it once, after the last one. */
  finish(): Required<Pick<Program, 'definitions' | 'strings' | 'inputs' | 'textInputs'>>;
};

export function createDraftDefinitions(): DraftDefinitions {
  const all: Definition[] = [];
  const strings = new Set<string>();
  /** Positions in `all` of each record's fields. */
  const recordFields = new Map<string, number[]>();
  /**
   * A record's fields share their source dependencies (#298): what reads one field reads the
   * record as written, so a control label (#128) can't take a constant field of a record that
   * also holds an input. Simplification still computes each field's own, narrower dependencies.
   */
  const shareDependencies = (): void => {
    for (const indices of recordFields.values()) {
      const deps = new Set<string>();
      for (const i of indices) for (const d of all[i]!.deps) deps.add(d);
      for (const i of indices) all[i] = { ...all[i]!, deps };
    }
  };
  return {
    all,
    add(definition, record) {
      const index = all.length;
      if (record !== undefined) recordFields.set(record, [...(recordFields.get(record) ?? []), index]);
      if (definition.kind === 'input' ? definition.text : definition.string) strings.add(definition.name);
      all.push(definition);
      return index;
    },
    finish() {
      shareDependencies();
      // A field of a record input is no input of its own: a host sets the whole record.
      const whole = all.filter((d): d is ScalarInput => d.kind === 'input' && !d.record);
      return {
        definitions: all, strings,
        inputs: whole.filter((d): d is Exclude<ScalarInput, TextInput> => !d.text),
        textInputs: whole.filter((d): d is TextInput => !!d.text),
      };
    },
  };
}
