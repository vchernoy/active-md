/** The types of the names above a statement while records are resolved (#298), with what else their uses need: arrays' expressions and lengths, functions' signatures. */
import { asNumber } from './as-number.js';
import type { Signatures } from './infer.js';
import { shownName } from './internal-names.js';
import type { BlockLines } from './line-names.js';
import { countNodes, MAX_RESOLVED_NODES } from './record-limits.js';
import { resolveRecords } from './records.js';
import type { DocTypes } from './resolve-scope.js';
import type { Type } from './shapes.js';
import type { ArrayCell, CalculatorLiteral, Diagnostic, Expr, Signature, Span } from './types.js';

type Resolution = ReturnType<typeof resolveRecords>;

export type DocumentTypes = {
  readonly typeOf: DocTypes;
  /** Undefined for a name that is no function, null for a function with an error. */
  readonly signatureOf: Signatures;
  /** What the uses of an array share. It gets the array's expression later, once the names in it are checked. */
  readonly cellOf: (name: string) => ArrayCell | undefined;
  /** An array's length, when its text shows it (#507). */
  readonly lengthOf: (name: string) => number | undefined;
  /** The type of a value that a module's input has by default (#611). */
  literalType(v: CalculatorLiteral): Type;
  /** `e` without its records. */
  resolve(e: Expr): Resolution;
  /** `resolve` for the definition of `name`, which also warns about comparisons that are always 0. */
  resolveValue(name: string, e: Expr): Resolution;
  /** `resolve` where only a number fits. */
  number(e: Expr, problems: Diagnostic[]): Expr;
  /** A name that is defined, as a value of this type; `unknown` when it has an error or reads a name with one. */
  define(name: string, type: Type): void;
  defineArray(name: string, type: Type, cell: ArrayCell, length?: number): void;
  defineFunction(name: string, signature: Signature | null): void;
};

export function createDocumentTypes(lines: BlockLines): DocumentTypes {
  const types = new Map<string, Type>();
  const cells = new Map<string, ArrayCell>();
  const lengths = new Map<string, number>();
  const signatures = new Map<string, Signature | null>();
  const typeOf: DocTypes = name => types.get(name);
  const lengthOf = (name: string): number | undefined => lengths.get(name);
  const options = { sigs: (fn: string) => signatures.get(fn), arrays: (name: string) => cells.get(name), lines };
  const resolve = (e: Expr): Resolution => resolveRecords(e, typeOf, options);
  return {
    typeOf,
    signatureOf: options.sigs,
    cellOf: options.arrays,
    lengthOf,
    literalType: v => typeof v === 'number' ? 'number' : v.declared ?? typeOf(v.key) ?? 'unknown',
    resolve,
    resolveValue: (name, e) => resolveRecords(e, typeOf, { ...options, current: name, lengths: lengthOf }),
    number(e, problems) {
      const { result, problems: found } = resolve(e);
      problems.push(...found);
      return asNumber(result, problems);
    },
    define(name, type) { types.set(name, type); },
    defineArray(name, type, cell, length) {
      types.set(name, type);
      cells.set(name, cell);
      if (length !== undefined) lengths.set(name, length);
    },
    defineFunction(name, signature) {
      types.set(name, 'unknown'); // calls are checked by the signature
      signatures.set(name, signature);
    },
  };
}

/** Records can make an expression much larger than its text: report a definition past the limit. */
export function checkDefinitionSize(r: { name: string; nameSpan: Span }, exprs: readonly Expr[], problems: Diagnostic[]): void {
  if (countNodes(exprs) > MAX_RESOLVED_NODES)
    problems.push({ severity: 'error', span: r.nameSpan, message: `"${shownName(r.name)}" is too large once its record fields are resolved (more than ${MAX_RESOLVED_NODES} steps)` });
}
