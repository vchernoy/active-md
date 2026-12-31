import { createActionCheck, type ApplyGuard } from './action-check.js';
import { compileExpression, type AllowMissing, type CompiledDisplayExpression, type CompiledExpression, type CompiledMissingExpression, type ExpressionContext } from './compile-expression.js';
import { compileRows, type CompiledRows, type RowsSpec } from './compile-rows.js';
import { evaluationProgram } from './evaluate.js';
import { createInputStore } from './input-store.js';
import { lengthOf, type LengthRange } from './lengths.js';
import { createSessionResults } from './session-results.js';
import { createSessionWrites } from './session-writes.js';
import { DEFAULT_LIMITS, type DisplayResult, type InputValue, type Limits, type NameResult, type NoneResult, type Program, type Result, type ScalarResult } from './types.js';

export type Session = {
  readonly program: Program;
  /**
   * Current result of a document name or built-in constant, or undefined if unknown. A
   * record-valued name gives `{ kind: 'record', fields }` (#333); read its fields by their dotted
   * names (`student.age`). An array-valued name, including an array input (#86), gives
   * `{ kind: 'array', items }`; `allInputValues()` snapshots every input together. A missing number (#547)
   * gives `{ kind: 'none' }`, and is `null` inside an array; an input never has one.
   */
  get(name: string): NameResult | undefined;
  /**
   * Current value of every numeric input. Array inputs (#86) are never included, so a host that saves
   * and restores this map keeps working unchanged; use `allInputValues()` to save them too.
   */
  inputValues(): ReadonlyMap<string, number>;
  /**
   * Current value of every input: numeric inputs, then string inputs, then the array inputs (#86) in
   * declaration order, each as a frozen array preserving order and repetitions unless the host binds it.
   * Whole record inputs follow the arrays as deeply frozen snapshots. A new map each call.
   */
  allInputValues(): ReadonlyMap<string, InputValue>;
  /**
   * Set an input. Returns an error message (and changes nothing) if the value is rejected. An array
   * input takes an ordered array of its declared element type, including repeats;
   * a number for an array input, or an array for a numeric one, is rejected. Supply all
   * fields of a record input together. Individual dotted writes are rejected.
   */
  set(name: string, value: InputValue): string | undefined;
  /**
   * Atomically validate and set a map of whole, declared inputs. The final combined array-member
   * limit is checked against the current values, not defaults or an intermediate edit. No pending
   * change is published on rejection. The optional host validator sees canonical values before
   * commit, as in apply. A no-op preserves results; successful changes join an enclosing batch,
   * otherwise recompute and notify once. A listener throwing after commit does not undo the inputs.
   * Reentrant writes during validation and immediate notification are rejected as in apply.
   */
  setMany(changes: ReadonlyMap<string, InputValue>, validate?: (name: string, value: InputValue) => string | undefined): string | undefined;
  /** Check the record shape and writable targets, and each field that is a constant against its input (#563).
   * A field that reads an input is not evaluated here; it is checked on commit. */
  checkApply(expression: string, sourceName?: string, protectedNames?: ReadonlySet<string>, guard?: ApplyGuard): string | undefined;
  /** Evaluate against committed values. An optional edit supplies event.value and is committed
   * unless overridden by the returned record. Both the edit and its replacement are validated.
   * A rejected action leaves every input unchanged. Ordinary downstream formula errors remain results. */
  apply(expression: string | undefined, edit?: { name: string; value: InputValue }, validate?: (name: string, value: InputValue) => string | undefined, guard?: ApplyGuard): string | undefined;
  /** Put every input back to its default, array inputs included. */
  reset(): void;
  /**
   * Several `set` calls as one change: each is checked and stored at once, and results are evaluated, and listeners
   * called, once, after `run`. Until then `get` gives the results from before; `inputValues` has the new values.
   */
  batch<T>(run: () => T): T;
  /**
   * The smallest and largest number of elements an array name can have over every input in its declared
   * range (CALC-NESTED "Lengths"): a document array, a record's array field (`b.rates`) or an array input
   * (0 to MAX_ARRAY_INPUT_LENGTH members). `element` is the same for the elements of an array of arrays.
   * Undefined for other names, names with an error, and arrays the analysis can't bound. Computed when asked.
   */
  lengthOf(name: string): LengthRange | undefined;
  /** Called with changed names after set, setMany, apply or reset. Returns an unsubscribe function. */
  subscribe(listener: (changed: ReadonlySet<string>) => void): () => void;
  /**
   * Compile a binding expression. Scoped constants shadow program names in this expression only. An
   * expression that can be missing (#547) is an error diagnostic; with `{ missing: true }` it compiles, and
   * `evaluate` can then give `{ kind: 'none' }`. Pass it only where a missing number has a display of its own.
   */
  compile(text: string, id: string | undefined, constants: ReadonlyMap<string, number> | undefined, options: AllowMissing): CompiledMissingExpression;
  compile(text: string, id?: string, constants?: ReadonlyMap<string, number>): CompiledExpression;
  /** Compile a scalar for plain-text display. Numeric-only sinks use compile. `{ missing: true }` is as for compile. */
  compileDisplay(text: string, id: string | undefined, constants: ReadonlyMap<string, number> | undefined, options: AllowMissing): CompiledMissingExpression<DisplayResult>;
  compileDisplay(text: string, id?: string, constants?: ReadonlyMap<string, number>): CompiledDisplayExpression;
  /**
   * Compile a row generator (#365): `from` gives the first row (a number or a record), `next` the
   * row after `row`, `until` the stop condition over `row`, and `cells` the scalars read from each
   * shown row. Inside `next`, `until` and `cells`, `row` is the current row; it shadows a document
   * name `row`, and block locals shadow it. `from` can't read it. With `rows` (#517) instead of
   * `next`, the rows are the elements of that array, after `from` when it is given; `rows` can't
   * read `row` either. A cell that can be missing (#547) is that cell's problem, unless `missing` allows it:
   * `true` for every cell, or the number of first cells that may be missing.
   */
  compileRows(spec: RowsSpec & { displayColumns?: undefined; missing: true | number }): CompiledRows<Result | NoneResult>;
  compileRows(spec: RowsSpec & { displayColumns?: number; missing: true | number }): CompiledRows<ScalarResult>;
  compileRows(spec: RowsSpec & { displayColumns: number }): CompiledRows<DisplayResult>;
  compileRows(spec: RowsSpec): CompiledRows;
};

/** A live evaluation of a program: inputs can change, and only affected names are recomputed. */
export function createSession(prepared: Program, limits: Limits = DEFAULT_LIMITS): Session {
  const program = evaluationProgram(prepared, limits);
  const inputs = createInputStore(program);
  const results = createSessionResults(program, inputs, limits);
  const checkAction = createActionCheck(program, inputs, limits, results.scalar);
  const expressions: ExpressionContext = { program, prepared, limits, results };
  return {
    program,
    get: results.get,
    inputValues: inputs.numbers,
    allInputValues: inputs.all,
    ...createSessionWrites(program, inputs, limits, checkAction, results),
    checkApply(text, source, protectedNames, guard) {
      const action = checkAction(text, source, protectedNames, guard);
      return typeof action === 'string' ? action : undefined;
    },
    batch: results.batch,
    lengthOf: name => lengthOf(prepared, name),
    subscribe: results.subscribe,
    compile: ((text: string, id?: string, constants?: ReadonlyMap<string, number>, options?: AllowMissing) =>
      compileExpression(expressions, text, id, { constants, display: false, missing: options?.missing === true })) as Session['compile'],
    compileDisplay: ((text: string, id?: string, constants?: ReadonlyMap<string, number>, options?: AllowMissing) =>
      compileExpression(expressions, text, id, { constants, display: true, missing: options?.missing === true })) as Session['compileDisplay'],
    compileRows: ((spec: RowsSpec & { displayColumns?: number; missing?: true | number }) => compileRows(expressions, spec)) as Session['compileRows'],
  };
}
