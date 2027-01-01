/**
 * The program while its statements are checked: every name defined so far, and what each one is. A statement adds its own
 * name once, without an error or with one, and reads what the statements above it added.
 */
import { bindCalls } from './calls.js';
import { inputMembers } from './record-input.js';
import type { DefinedNames } from './references.js';
import { isArrays, isRows } from './shapes.js';
import { MAX_ARRAY_INPUT_TOTAL, type ArrayCell, type ArrayInput, type ArrayType, type Definition, type Diagnostic, type Expr, type InputValue, type NameInfo, type Program, type RecordInput, type Shape, type Span, type TextInput, type UserFunction } from './types.js';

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
  const names = new Map<string, NameInfo>();
  const broken = new Map<string, Diagnostic>();
  const definitions: Definition[] = [];
  const functions = new Map<string, UserFunction>();
  const records = new Map<string, Shape>();
  const strings = new Set<string>();
  const arrays = new Map<string, Expr>();
  const rowShapes = new Map<string, Shape>();
  const stringArrays = new Set<string>();
  const emptyArrays = new Set<string>();
  const nestedArrays = new Map<string, ArrayType>();
  const arrayInputs: ArrayInput[] = [];
  const recordInputs: RecordInput[] = [];
  let members = 0;
  /** Positions in `definitions` of each record's fields. */
  const recordFields = new Map<string, number[]>();
  // The document names each computed array reads, its arrays already expanded. An array name has no
  // session result, so a definition that reads it depends on these instead: otherwise a session
  // running the unsimplified program would never recompute the reader when an input changes.
  const arrayDeps = new Map<string, ReadonlySet<string>>();
  const expandArrays = (deps: Set<string>): Set<string> => {
    for (const name of [...deps]) {
      const through = arrayDeps.get(name);
      if (!through) continue;
      deps.delete(name);
      for (const d of through) deps.add(d);
    }
    return deps;
  };
  const defined: DefinedNames = { names, functions, modules };
  const setArray = (name: string, span: Span, type: ArrayType, cell: ArrayCell, expr: Expr): void => {
    names.set(name, { kind: 'array', span, index: -1 });
    arrays.set(name, expr);
    cell.expr = expr;
    if (isRows(type)) rowShapes.set(name, type.rows);
    else if (isArrays(type)) nestedArrays.set(name, type.of);
    else if (type === 'strings') stringArrays.add(name);
    else if (type === 'empty') emptyArrays.add(name);
  };
  return {
    names, functions, definitions, arrayInputs, firstAt, lines, modules,
    isBroken: name => broken.has(name),
    bind: (expr, name) => bindCalls(expr, defined, name),
    addBroken(name, kind, span, problems, parts = []) {
      const error = { ...problems[0]!, name };
      names.set(name, { kind, span, index: -1 });
      broken.set(name, error);
      for (const [part, kind] of parts) {
        names.set(part, { kind, span, index: -1 });
        broken.set(part, error);
      }
    },
    addValue({ name, nameSpan, span, expr, string, record }, deps) {
      names.set(name, { kind: 'value', span: nameSpan, index: definitions.length });
      if (record !== undefined) recordFields.set(record, [...(recordFields.get(record) ?? []), definitions.length]);
      if (string) strings.add(name);
      definitions.push({ kind: 'value', ...(string ? { string } : {}), name, expr, span, deps: expandArrays(deps) });
    },
    addFunction(fn, nameSpan) {
      names.set(fn.name, { kind: 'function', span: nameSpan, index: -1 });
      functions.set(fn.name, fn);
    },
    addRecord(name, span, shape, nested) {
      names.set(name, { kind: 'record', span, index: -1 });
      records.set(name, shape);
      for (const [path, child] of nested) records.set(path, child);
    },
    addArray(name, span, type, cell, expr, deps) {
      setArray(name, span, type, cell, expr);
      arrayDeps.set(name, expandArrays(deps));
    },
    addInput(input, nameSpan) {
      names.set(input.name, { kind: 'input', span: nameSpan, index: definitions.length });
      if (input.text) strings.add(input.name);
      definitions.push(input);
    },
    addInputArray(name, span, type, cell) { setArray(name, span, type, cell, { kind: 'ref', name, span }); },
    hasRoomFor: value => members + inputMembers(value) <= MAX_ARRAY_INPUT_TOTAL,
    addStructuredInput(input) {
      members += inputMembers(input.default);
      if ('shape' in input) recordInputs.push(input); else arrayInputs.push(input);
    },
    finish() {
      // A record's fields share their source dependencies (#298): what reads one field reads the
      // record as written, so a control label (#128) can't take a constant field of a record that
      // also holds an input. Simplification still computes each field's own, narrower dependencies.
      for (const indices of recordFields.values()) {
        const deps = new Set<string>();
        for (const i of indices) for (const d of definitions[i]!.deps) deps.add(d);
        for (const i of indices) definitions[i] = { ...definitions[i]!, deps };
      }
      const whole = definitions.filter((d): d is ScalarInput => d.kind === 'input' && !d.record);
      const textInputs = whole.filter((d): d is TextInput => !!d.text);
      return {
        definitions, names, broken, functions,
        ...(modules.length ? { modules } : {}),
        inputs: whole.filter((d): d is Exclude<ScalarInput, TextInput> => !d.text),
        ...(textInputs.length ? { textInputs } : {}),
        ...(records.size ? { records } : {}), ...(strings.size ? { strings } : {}),
        ...(arrays.size ? { arrays } : {}), ...(arrayDeps.size ? { arrayDeps } : {}), ...(rowShapes.size ? { rowShapes } : {}),
        ...(stringArrays.size ? { stringArrays } : {}), ...(emptyArrays.size ? { emptyArrays } : {}), ...(nestedArrays.size ? { nestedArrays } : {}),
        ...(arrayInputs.length ? { arrayInputs } : {}), ...(recordInputs.length ? { recordInputs } : {}),
      };
    },
  };
}
