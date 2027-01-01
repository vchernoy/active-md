import { asNumber } from './as-number.js';
import type { Signatures } from './infer.js';
import type { BlockLines } from './line-names.js';
import { resolveArray, resolveIndex } from './resolve-array.js';
import { resolveBlock } from './resolve-block.js';
import { resolveCall } from './resolve-call.js';
import { createComparisons } from './resolve-comparison.js';
import { resolveIf } from './resolve-if.js';
import { createFoldRule, resolveFor } from './resolve-loops.js';
import { resolveField, resolveRecord } from './resolve-record.js';
import { createReport, type Report } from './resolve-report.js';
import { createScope, type DocTypes, type Scope, type ScopeOptions } from './resolve-scope.js';
import { resolveWith } from './resolve-with.js';
import { labelOf, ofType, toArray, unresolved, type Resolve, type Resolved } from './resolved.js';
import { isArrayType, isShape } from './shapes.js';
import { PLUS_STRING } from './text.js';
import type { Diagnostic, Expr } from './types.js';

/**
 * Records in the document (#298): `{ field: expr, … }` and `expr.field`.
 *
 * Every field access on a known record is resolved to that field's own expression, and a
 * record-valued name becomes one name per leaf, named with dots (`q.state.balance`).
 * Fields are lazy (an unread field is never evaluated) and
 * constants fold per field. Records passed to or returned by user functions (#316) stay record
 * values at run time: a call's argument is built here as a record expression, and a field of a
 * call's result is read with a run-time field access.
 *
 * This module puts the rules for each kind of expression together. The other parts of calc take what they need of
 * records from here.
 */

export { asNumber } from './as-number.js';
export { describe, endsInNone, literalLength, UNREAD } from './expr-facts.js';
export { distance } from './field-hint.js';
export { lineNote, linePlace, type BlockLines } from './line-names.js';
export { fieldsOf, toExpr } from './record-form.js';
export { countNodes, MAX_FIELDS, MAX_LEAVES, MAX_RESOLVED_NODES, tooManyFields } from './record-limits.js';
export type { DocTypes } from './resolve-scope.js';
export { unknownDerive } from './resolve-with.js';
export { arrayExtras, arrayType, onlyNumbers, type Resolved } from './resolved.js';
export { refine, sameArray, sameShape } from './shape-match.js';
export { isArrays, isArrayType, isRows, isUnknown, markUnknown, type Type } from './shapes.js';
export { arrayTypeName, fieldList } from './type-names.js';

/** `sigs`: the signatures of the functions defined so far (#316). `lines`: where messages name another line. */
export type ResolveOptions = ScopeOptions & { sigs?: Signatures; lines?: BlockLines };

/** Resolve the records in one statement or binding (#298). */
export function resolveRecords(e: Expr, doc: DocTypes, options: ResolveOptions = {}): { result: Resolved; problems: Diagnostic[]; warnings: Diagnostic[] } {
  const report = createReport();
  const scope = createScope(doc, options);
  const result = createResolver(scope, report, options)(e);
  const self = scope.selfRead();
  if (self && result.t === 'record') report.error(self, `"${options.current}" can't refer to itself`);
  return { result, problems: report.problems, warnings: report.warnings };
}

/** The type of each kind of expression, with the expression that computes it once no field is read from a record it knows. */
function createResolver(scope: Scope, report: Report, { sigs = () => undefined, lines }: ResolveOptions): Resolve {
  const comparisons = createComparisons(scope, report);
  const fold = createFoldRule(resolve, scope, report);
  const number = (e: Expr): Expr => asNumber(resolve(e), report.problems);
  function resolve(e: Expr): Resolved {
    switch (e.kind) {
      case 'str': return { t: 'string', expr: e };
      // A missing number is a number (#547): where it can go is checked by the analysis in missing.ts.
      case 'num': case 'none': return { t: 'number', expr: e };
      // A left-out element (#396) fits the other branches of its if, whatever their type (#507).
      case 'skip': return { t: 'unknown', expr: e };
      case 'ref': return resolveName(e, scope);
      case 'arrayRef': { const t = scope.document(e.name); return toArray(e, isArrayType(t) ? t : 'array'); }
      case 'neg': return { t: 'number', expr: { ...e, arg: number(e.arg) } };
      case 'not':
        if (e.arg.kind === 'bin' && e.arg.op === 'in') comparisons.negated(e.arg, e.span);
        return { t: 'number', expr: { ...e, arg: number(e.arg) } };
      case 'coalesce': return { t: 'number', expr: { ...e, left: number(e.left), right: number(e.right) } };
      case 'bin': {
        const left = resolve(e.left), beforeRight = report.mark(), right = resolve(e.right);
        if (e.op === '==' || e.op === '!=') return comparisons.equality(e, left, right);
        // The right operand already explains why it is invalid; don't diagnose its recovery type (#425).
        if (e.op === 'in') return report.failedSince(beforeRight) ? unresolved(e.span) : comparisons.membership(e, left, right);
        const operand = (r: Resolved): Expr => asNumber(r, report.problems, e.op === '+' && r.t === 'string' ? PLUS_STRING : undefined);
        return { t: 'number', expr: { ...e, left: operand(left), right: operand(right) } };
      }
      case 'call': return resolveCall(e, sigs, resolve, scope, report);
      case 'if': return resolveIf(e, e.args.map(resolve), report);
      case 'block': return resolveBlock(e, resolve, scope, report, lines);
      case 'record': return resolveRecord(e, resolve, report);
      case 'field': return resolveField(e, resolve(e.of), report);
      case 'with': return resolveWith(e, resolve(e.base), resolve(e.rec), report);
      case 'array': return resolveArray(e, resolve, report);
      case 'index': return resolveIndex(e, resolve(e.of), number(e.index), report);
      case 'for': return resolveFor(e, resolve, scope, report);
      case 'loop': return fold(e);
    }
  }
  return resolve;
}

/** What a name stands for where it is read. */
function resolveName(e: Extract<Expr, { kind: 'ref' }>, scope: Scope): Resolved {
  const { type, from } = scope.read(e.name, e.span);
  const arrays = from === 'document' ? scope.arrays : undefined;
  // A record bound at run time has its fields read at run time, never as names; the others are names of their own.
  // A document record's array fields are document arrays (milestone 4b); a block local's are locals.
  if (isShape(type)) return { t: 'record', shape: type, form: from === 'value' ? { k: 'expr', expr: e } : { k: 'ref', name: e.name, ...(arrays ? { arrays } : {}) }, span: e.span, ...labelOf(e.name) };
  // A document array is read where it is used (#376); a block local stays a local.
  // It stays a read of that name, evaluated in document scope, so this expression's locals
  // can't capture the names the array reads.
  const cell = isArrayType(type) ? arrays?.(e.name) : undefined;
  return ofType(type, cell ? { kind: 'arrayRef', name: e.name, cell, span: e.span } : e);
}
