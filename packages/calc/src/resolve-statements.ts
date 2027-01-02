/**
 * Resolves records in every statement (#298), in document order. A record-valued definition becomes a `record` statement
 * followed by one `value` statement per numeric field; everything after this sees only numeric expressions. A statement
 * whose records don't check becomes `broken`, and carries its other problems (`more`), which are reported right after the
 * first.
 */
import { checkDefinitionSize, createDocumentTypes, type DocumentTypes } from './document-types.js';
import { literalLength } from './expr-facts.js';
import { inferFunction } from './infer.js';
import { ownName } from './internal-names.js';
import type { BlockLines } from './line-names.js';
import { fieldsOf } from './record-form.js';
import { tooManyFields } from './record-limits.js';
import { resolveInput, type Failure } from './resolve-input.js';
import { arrayType, type Resolved } from './resolved.js';
import { sameShape } from './shape-match.js';
import type { Statement, StatementOf } from './statement.js';
import type { ArrayCell, Diagnostic, Expr, Shape } from './types.js';

/** What is found on the way, besides the statements. */
type Findings = {
  readonly diagnostics: Diagnostic[];
  /** The values whose type is unknown because they read a name with an error (#331). */
  readonly untyped: Set<string>;
};
type ResolvedDocument = { readonly statements: readonly Statement[]; readonly diagnostics: readonly Diagnostic[]; readonly untyped: ReadonlySet<string> };

export function resolveStatements(statements: readonly Statement[], lines: BlockLines): ResolvedDocument {
  const types = createDocumentTypes(lines);
  const names = new Set(statements.map(s => s.name));
  const findings: Findings = { diagnostics: [], untyped: new Set() };
  const resolved = statements.flatMap(s => {
    if (types.typeOf(s.name) !== undefined) return [resolveRepeated(s, types)];
    const found = resolveStatement(s, types, name => names.has(name), findings);
    return 'problems' in found ? [failed(s, found, types)] : found;
  });
  return { statements: resolved, ...findings };
}

function resolveStatement(s: Statement, types: DocumentTypes, isDefined: (name: string) => boolean, findings: Findings): Statement[] | Failure {
  switch (s.kind) {
    case 'input': {
      const input = resolveInput(s, types, isDefined);
      return 'problems' in input ? input : [input];
    }
    case 'function': return resolveFunction(s, types);
    case 'value': return resolveValue(s, types, findings);
    case 'assert': return [resolveAssertion(s, types, findings)];
    case 'broken': case 'record': case 'array': defineUnknown(s, types); return [s];
  }
}

/** The name exists, but nothing is known about it: its uses say nothing more. */
function defineUnknown(s: Statement, types: DocumentTypes): void {
  if (s.kind === 'function' || (s.kind === 'broken' && s.function)) types.defineFunction(s.name, null);
  else types.define(s.name, 'unknown');
}

/** The statement whose records don't check. */
function failed(s: Statement, failure: Failure, types: DocumentTypes): StatementOf<'broken'> {
  // A pattern's checks come before the name that carries them: back to the order they are written in (#844).
  const problems = s.kind === 'value' && s.checked ? [...failure.problems].sort((a, b) => a.span.start - b.span.start) : failure.problems;
  defineUnknown(s, types);
  const locals = s.kind === 'function' && s.body.kind === 'block' ? s.body.defs.map(d => d.nameSpan) : [];
  return {
    kind: 'broken', name: s.name, nameSpan: s.nameSpan, error: problems[0]!, ...(problems.length > 1 ? { more: problems.slice(1) } : {}),
    ...(s.kind === 'function' ? { function: true as const } : {}), ...(failure.array ? { array: true as const } : {}), ...(locals.length ? { locals } : {}),
  };
}

/** A repeated name is reported as such and never analysed, but the checks it carries are for the whole pattern (#844). */
function resolveRepeated(s: Statement, types: DocumentTypes): Statement {
  if (s.kind !== 'value' || !s.checked || s.expr.kind !== 'block') return s;
  const { problems } = types.resolve({ ...s.expr, result: { kind: 'num', value: 0, span: s.nameSpan } });
  return problems.length ? { kind: 'broken', name: s.name, nameSpan: s.nameSpan, error: problems[0]!, more: problems.slice(1) } : s;
}

/** An assertion (#553) is a number, as a condition is; it names nothing, so a problem is reported directly. */
function resolveAssertion(s: StatementOf<'assert'>, types: DocumentTypes, { diagnostics }: Findings): Statement {
  const problems: Diagnostic[] = [];
  const expr = types.number(s.expr, problems);
  checkDefinitionSize(s, [expr], problems);
  diagnostics.push(...problems);
  return problems.length ? { ...s, failed: true } : { ...s, expr };
}

/** Records in a function stay record values; its signature is checked at each call (#316). */
function resolveFunction(s: StatementOf<'function'>, types: DocumentTypes): Statement[] | Failure {
  const { signature, body, problems: found } = inferFunction(s.name, s.nameSpan, s.params, s.body, types.typeOf, types.signatureOf, types.cellOf, s.declaredParams?.map(types.literalType));
  const problems = [...found];
  checkDefinitionSize(s, [body], problems);
  if (problems.length || !signature) return { problems };
  types.defineFunction(s.name, signature);
  return [{ ...s, body, signature }];
}

function resolveValue(s: StatementOf<'value'>, types: DocumentTypes, { diagnostics, untyped }: Findings): Statement[] | Failure {
  const { result, problems: found, warnings } = types.resolveValue(s.name, s.expr);
  for (const w of warnings) diagnostics.push({ ...w, name: s.name });
  const mismatch = found.length ? undefined : checkBinding(s, result, types);
  if (mismatch) return { problems: [mismatch] };
  const problems = [...found];
  if (result.t === 'record') return resolveRecord(s, result, types, problems);
  checkDefinitionSize(s, [result.expr], problems);
  if (problems.length) return { problems };
  // An array-valued name (#376) never becomes a result: its uses evaluate it (an arrayRef).
  if (result.t === 'array') return [arrayStatement(s, s.name, result.expr, result, types)];
  // A value whose type is unknown because it reads a name with an error stays unknown (#331),
  // so its readers get that error, not "is a number, not a record".
  types.define(s.name, result.t);
  if (result.t === 'unknown') untyped.add(s.name);
  return [{ ...s, expr: result.expr, ...(result.t === 'string' ? { string: true as const } : {}) }];
}

/** The problem of a module's binding (#611) that doesn't have the type of its default. Partial bindings are checked too, even if no call uses them yet. */
function checkBinding(s: StatementOf<'value'>, result: Resolved, types: DocumentTypes): Diagnostic | undefined {
  const expected = s.binding === undefined || result.t === 'unknown' ? 'unknown' : types.literalType(s.binding);
  if (expected === 'unknown' || result.t === 'unknown') return undefined;
  const actual = result.t === 'record' ? result.shape : result.t === 'array' ? arrayType(result) : result.t;
  const why = sameShape(new Map([['value', expected]]), new Map([['value', actual]]));
  return why ? { severity: 'error', span: s.span, message: `binding "${ownName(s.name)}" must match its default: ${why}` } : undefined;
}

/** The record itself, then one statement for each field. */
function resolveRecord(s: StatementOf<'value'>, result: Extract<Resolved, { t: 'record' }>, types: DocumentTypes, problems: Diagnostic[]): Statement[] | Failure {
  const nested: [string, Shape][] = [];
  const fields = problems.length || tooManyFields(s.name, result, problems) ? [] : fieldsOf(s.name, result, nested);
  checkDefinitionSize(s, fields.map(([, e]) => e), problems);
  if (problems.length) return { problems };
  types.define(s.name, result.shape);
  return [
    { kind: 'record', name: s.name, nameSpan: s.nameSpan, span: s.span, shape: result.shape, nested },
    // An array field is a document array named `record.field` (CALC-NESTED milestone 4b), read where it is used.
    ...fields.map(([name, expr, array, string]): Statement => array ? { ...arrayStatement(s, name, expr, array, types), record: s.name }
      : { kind: 'value', name, nameSpan: s.nameSpan, expr, span: s.span, record: s.name, ...(string ? { string: true as const } : {}) }),
  ];
}

/** The array `name`, which `s` defines: the whole value or a field of it. */
function arrayStatement(s: StatementOf<'value'>, name: string, expr: Expr, array: Extract<Resolved, { t: 'array' }>, types: DocumentTypes): StatementOf<'array'> {
  const type = arrayType(array), cell: ArrayCell = {};
  types.defineArray(name, type, cell, literalLength(expr, types.lengthOf));
  return { kind: 'array', name, nameSpan: s.nameSpan, span: s.span, expr, type, cell };
}
