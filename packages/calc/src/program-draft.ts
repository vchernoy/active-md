/**
 * The program while its statements are checked: every name defined so far, and what each one is. A statement adds its own
 * name once, without an error or with one, and reads what the statements above it added.
 */
import { bindCalls } from './calls.js';
import { createDraftArrays } from './draft-arrays.js';
import { createDraftDefinitions } from './draft-definitions.js';
import { createDraftInputs } from './draft-inputs.js';
import { createDraftNames } from './draft-names.js';
import type { DefinedNames } from './references.js';
import type { ArrayCell, ArrayInput, ArrayType, Definition, Diagnostic, Expr, InputValue, NameInfo, Program, RecordInput, Shape, Span, UserFunction } from './types.js';

type ScalarInput = Extract<Definition, { kind: 'input' }>;

export type ProgramDraft = { readonly [K in keyof DefinedNames]-?: NonNullable<DefinedNames[K]> } & {
  /** The numbers and strings, in document order. */
  readonly definitions: readonly Definition[];
  readonly arrayInputs: readonly ArrayInput[];
  isBroken(name: string): boolean;
  /** `expr` with its calls linked to the functions above it. `name`: the value that it defines. */
  bind(expr: Expr, name?: string): Expr;

  /** `name` exists, with an error, the first of `problems`, which its uses then give. `parts`: names of its own, such as the fields of a record input, with the same error. */
  addBroken(name: string, kind: NameInfo['kind'], span: Span, problems: readonly Diagnostic[], parts?: Iterable<readonly [string, NameInfo['kind']]>): void;
  /** `deps`: the document names that `expr` reads, through functions too. `record`: the record that the value is a field of. */
  addValue(value: { name: string; nameSpan: Span; span: Span; expr: Expr; string?: true; record?: string }, deps: Set<string>): void;
  addFunction(fn: UserFunction, nameSpan: Span): void;
  addRecord(name: string, span: Span, shape: Shape, nested: Iterable<readonly [string, Shape]>): void;
  /** `cell`: what the array's uses share; it gets the expression here. */
  addArray(name: string, span: Span, type: ArrayType, cell: ArrayCell, expr: Expr, deps: Set<string>): void;
  /** A number or a string that a reader can change, alone or as a field of a record input. `nameSpan`: where its name is written. */
  addInput(input: ScalarInput, nameSpan: Span): void;
  /** An array that a reader can change, alone or in a record input. Reading it reads its name, so it stays live. */
  addInputArray(name: string, span: Span, type: ArrayType, cell: ArrayCell): void;
  /** True when the arrays in `value` still fit the limit for all inputs of the document. */
  hasRoomFor(value: InputValue): boolean;
  /** What a host sets as a whole: an array input or a record input, whose parts are added one by one. */
  addStructuredInput(input: ArrayInput | RecordInput): void;

  /** Everything that was added. */
  finish(): DraftProgram;
};
export type DraftProgram = Omit<Program, 'diagnostics'>;

export function createProgramDraft({ firstAt, lines, modules = [] }: Pick<ProgramDraft, 'firstAt' | 'lines'> & Partial<Pick<ProgramDraft, 'modules'>>): ProgramDraft {
  const { names, broken, add: addName, addBroken } = createDraftNames();
  const definitions = createDraftDefinitions();
  const arrays = createDraftArrays();
  const inputs = createDraftInputs();
  const functions = new Map<string, UserFunction>();
  const records = new Map<string, Shape>();
  const defined: DefinedNames = { names, functions, modules };
  return {
    names, functions, definitions: definitions.all, arrayInputs: inputs.arrayInputs, firstAt, lines, modules,
    isBroken: name => broken.has(name),
    bind: (expr, name) => bindCalls(expr, defined, name),
    addBroken,
    addValue({ name, nameSpan, span, expr, string, record }, deps) {
      const index = definitions.add({ kind: 'value', ...(string ? { string } : {}), name, expr, span, deps: arrays.expand(deps) }, record);
      addName(name, 'value', nameSpan, index);
    },
    addFunction(fn, nameSpan) {
      addName(fn.name, 'function', nameSpan);
      functions.set(fn.name, fn);
    },
    addRecord(name, span, shape, nested) {
      addName(name, 'record', span);
      records.set(name, shape);
      for (const [path, child] of nested) records.set(path, child);
    },
    addArray(name, span, type, cell, expr, deps) {
      addName(name, 'array', span);
      arrays.add(name, type, cell, expr, deps);
    },
    addInput(input, nameSpan) { addName(input.name, 'input', nameSpan, definitions.add(input)); },
    addInputArray(name, span, type, cell) {
      addName(name, 'array', span);
      arrays.add(name, type, cell, { kind: 'ref', name, span });
    },
    hasRoomFor: inputs.hasRoomFor,
    addStructuredInput: inputs.add,
    finish() {
      const { definitions: all, strings, inputs: numbers, textInputs } = definitions.finish();
      const { arrayInputs, recordInputs } = inputs;
      return {
        definitions: all, names, broken, functions, ...present({ modules }), inputs: numbers,
        ...present({ textInputs, records, strings, ...arrays.parts, arrayInputs, recordInputs }),
      };
    },
  };
}

/** `parts` without the empty ones: a program has only the parts that its document needs. */
function present<T extends Record<string, { readonly size: number } | { readonly length: number }>>(parts: T): Partial<T> {
  return Object.fromEntries(Object.entries(parts).filter(([, part]) => ('size' in part ? part.size : part.length) > 0)) as Partial<T>;
}
