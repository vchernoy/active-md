/**
 * A statement of a calc block. The parser makes it with its expressions as written; resolving records (resolve-statements.ts)
 * replaces them, or the whole statement, by ones that only read numbers, strings and arrays.
 */
import type { WrittenConstraint } from './input-constraints.js';
import type { InputTemplate } from './input-template.js';
import type { ArrayCell, ArrayType, CalculatorLiteral, Diagnostic, Expr, Shape, Signature, Span } from './types.js';

export type Statement =
  /** `cell`: set for an array input (#86), whose default is an array literal; its uses read the input through it. */
  /** `domain` (#566): `in [10, 15, 20]` or `in name`, an array of constants, instead of a range. */
  | { kind: 'input'; name: string; nameSpan: Span; default: Expr; range?: { min: Expr; max: Expr }; domain?: Expr; text?: true; span: Span; cell?: ArrayCell; constraint?: WrittenConstraint; template?: InputTemplate }
  /** `record`: the record-valued name this numeric field belongs to (#298). */
  /** `checked`: a name of a top-level pattern that also carries checks of its placeholder fields (#818). */
  | { kind: 'value'; name: string; nameSpan: Span; expr: Expr; span: Span; record?: string; string?: true; binding?: CalculatorLiteral; checked?: true }
  /** `signature`: the function's inferred types (#316), set once its records check. */
  /** `patternNames`: where the names of its parameter patterns are written (#809), which are its body's first locals. */
  | { kind: 'function'; name: string; nameSpan: Span; params: string[]; paramSpans: Span[]; body: Expr; span: Span; signature?: Signature; declaredParams?: readonly CalculatorLiteral[]; memberCount?: number; patternNames?: readonly Span[] }
  /** A record-valued name (#298). Its numeric fields follow it as `value` statements named `name.field…`. */
  | { kind: 'record'; name: string; nameSpan: Span; span: Span; shape: Shape; nested: [string, Shape][] }
  /** An array-valued name (#376): not a definition; every use reads `expr` in place, through `cell`. */
  /** `record`: an array field of that document record (CALC-NESTED milestone 4b), named `record.field`. */
  | { kind: 'array'; name: string; nameSpan: Span; span: Span; expr: Expr; type: ArrayType; cell: ArrayCell; record?: string }
  /** A statement that failed to parse but clearly defines `name`; the name exists, as an error. */
  /** `locals`: where the locals at the top of its body are written. Nobody checks which of them it reads. */
  | { kind: 'broken'; name: string; nameSpan: Span; error: Diagnostic; /** The problems after the first one, reported right after it (#844). */ more?: readonly Diagnostic[]; function?: true; array?: true; locals?: readonly Span[] }
  /**
   * `assert expr` or `assert expr, "message"` (#553, #595): checked during analysis, never evaluated for
   * readers. It defines no name: `name` is a private key no document name can spell, `nameSpan` the
   * `assert` keyword.
   */
  | { kind: 'assert'; name: string; nameSpan: Span; expr: Expr; message?: string; span: Span; failed?: true };

export type StatementOf<K extends Statement['kind']> = Extract<Statement, { kind: K }>;
