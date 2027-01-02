/** Resolves the records in an input statement: finds the input's type and splits a structured default into its leaves (#578). */
import { constant } from './builtins.js';
import { checkDefinitionSize, type DocumentTypes } from './document-types.js';
import { constraintType, replaceLists, type ListConstraint, type WrittenConstraint } from './input-constraints.js';
import { inputTemplate } from './input-template.js';
import { tooManyFields } from './record-limits.js';
import { collectRefs } from './references.js';
import { arrayType, type Resolved } from './resolved.js';
import { refine, sameShape } from './shape-match.js';
import { isRows, type Type } from './shapes.js';
import type { StatementOf } from './statement.js';
import type { ArrayCell, Diagnostic, Expr, Shape, Span } from './types.js';

type Input = StatementOf<'input'>;
type Structure = Extract<Resolved, { t: 'record' | 'array' }>;
/** A statement that doesn't check, with its problems in the order they are reported. `array`: its name is an array's. */
export type Failure = { problems: Diagnostic[]; array?: boolean };

/** The input as the names pass takes it, or why not. `isDefined`: whether any statement of the document defines a name. */
export function resolveInput(r: Input, types: DocumentTypes, isDefined: (name: string) => boolean): Input | Failure {
  const problems: Diagnostic[] = [];
  const open = (e: Expr, result: Resolved): boolean => readsUntyped(e, result, types, isDefined);
  const allowed = resolveLists(r, types, open, problems);
  // Resolve a literal as a whole so empty children can learn their element types from
  // siblings, using exactly the same rules as ordinary computed arrays and records.
  const { result, problems: found } = types.resolve(r.default);
  const domain = r.domain && (result.t === 'string' || result.t === 'record' || result.t === 'array') ? resolveDomain(r.domain, types, open) : undefined;
  if (result.t === 'string') return stringInput(r, result.expr, domain, types, [...problems, ...found]);
  if (r.default.kind === 'array' || r.default.kind === 'record' || (result.t === 'record' && r.domain))
    return structuredInput(r, result, allowed, domain, types, [...problems, ...found]);
  return numberInput(r, result, types, problems);
}

/** The domain of an input that isn't a number. `open`: it reads a name with an error, so nothing is known about its type. */
type Domain = { expr: Expr; span: Span; type?: Type | undefined; open: boolean; problems: readonly Diagnostic[] };

function resolveDomain(e: Expr, types: DocumentTypes, open: (e: Expr, result: Resolved) => boolean): Domain {
  const { result, problems } = types.resolve(e);
  return {
    expr: result.t === 'array' ? result.expr : e, span: e.span, problems,
    type: result.t === 'array' ? arrayType(result) : undefined, open: !problems.length && open(e, result),
  };
}

/** The list of a string domain, or of records of the shape `expected`; undefined with a problem. */
function domainOf(expected: Shape | 'string', domain: Domain | undefined, problems: Diagnostic[]): Expr | undefined {
  if (!domain) return undefined;
  problems.push(...domain.problems);
  const { type } = domain;
  if (domain.open) return domain.expr;
  if (!type || (expected === 'string' ? type !== 'strings' : !isRows(type) || sameShape(type.rows, expected))) {
    problems.push({ severity: 'error', span: domain.span, message: expected === 'string'
      ? 'a string domain needs a list of strings' : 'a domain cannot constrain a record input unless it lists records of the same shape' });
    return undefined;
  }
  return domain.expr;
}

/**
 * A list of allowed values that reads a name with an error, or one not defined above, says nothing about
 * the types: the names pass reports that name, and the input, which then has an error, stays untyped.
 */
function readsUntyped(e: Expr, result: Resolved, types: DocumentTypes, isDefined: (name: string) => boolean): boolean {
  const refs = new Map<string, Span>();
  collectRefs(e, refs, [], { calls: [] });
  return result.t === 'unknown' || (result.t === 'array' && !!result.open)
    || [...refs.keys()].some(ref => types.typeOf(ref) === undefined && (constant(ref) === undefined || isDefined(ref)));
}

/** The constraint with the lists inside it (#578) resolved. `typed`: every list has a type, so the constraint gives the input's. */
type Allowed = { constraint?: WrittenConstraint | undefined; lists: readonly Expr[]; typed: boolean };

function resolveLists(r: Input, types: DocumentTypes, open: (e: Expr, result: Resolved) => boolean, problems: Diagnostic[]): Allowed {
  let typed = true;
  const lists: Expr[] = [];
  const constraint = r.constraint && replaceLists(r.name, r.constraint, (list): ListConstraint => {
    const { result, problems: found } = types.resolve(list.expr);
    problems.push(...found);
    const t = result.t === 'array' ? arrayType(result) : undefined;
    const untyped = !found.length && open(list.expr, result);
    if (untyped) typed = false;
    else if (t === 'empty') problems.push({ severity: 'error', span: list.expr.span, message: 'a domain needs at least one value' });
    else if (!found.length && t !== 'array' && t !== 'strings') problems.push({ severity: 'error', span: list.expr.span,
      message: `a domain inside a constraint lists numbers or strings, such as ["A", "B"]; this is ${t !== undefined ? `an array of ${isRows(t) ? 'records' : 'arrays'}` : result.t === 'record' ? 'a record' : result.t === 'string' ? 'a string' : list.expr.kind === 'none' ? 'none, a missing number' : 'a number'}` });
    const expr = result.t === 'array' ? result.expr : list.expr;
    lists.push(expr);
    return { kind: 'list', expr, of: t === 'strings' ? 'string' : 'number' };
  });
  return { constraint, lists, typed };
}

function stringInput(r: Input, value: Expr, from: Domain | undefined, types: DocumentTypes, problems: Diagnostic[]): Input | Failure {
  if (r.range || (r.constraint && r.constraint.kind !== 'string'))
    problems.push({ severity: 'error', span: r.default.span, message: 'a string input needs a string constraint or a list of strings' });
  const domain = domainOf('string', from, problems);
  checkDefinitionSize(r, [value, ...(domain ? [domain] : [])], problems);
  if (problems.length) return { problems };
  types.define(r.name, 'string');
  return { ...r, text: true, default: value, ...(domain ? { domain } : {}) };
}

function structuredInput(r: Input, result: Resolved, allowed: Allowed, from: Domain | undefined, types: DocumentTypes, problems: Diagnostic[]): Input | Failure {
  const array = r.default.kind === 'array';
  if (!problems.length && (result.t === 'record' || result.t === 'array')) {
    const { constraint } = allowed;
    const typed = allowed.typed && !from?.open;
    // Resolve open [] leaves before the template closes them to numeric arrays.
    const refined = result.t === 'record' && isRows(from?.type)
      ? { ...result, shape: refine(result.shape, from.type.rows) }
      : result.t === 'array' && arrayType(result) === 'empty' && from?.type === 'strings'
        ? { t: 'array' as const, expr: result.expr, strings: true as const } : result;
    const inferred = refined.t === 'record' ? refined.shape : arrayType(refined);
    const declared = typed && constraint ? constraintType(constraint) : undefined;
    // The original array syntax (including bare []) remains a numeric sequence.
    const numeric = (inferred === 'array' || inferred === 'empty') && (!declared || declared === 'array');
    const input = numeric && result.t === 'array'
      ? numberListInput(r, result.expr, { ...allowed, typed }, types, problems)
      : templateInput(r, result, refined, { ...allowed, typed }, from, types, problems);
    if (input) return input;
  }
  if (!problems.length) problems.push({ severity: 'error', span: r.default.span, message: 'invalid structured input default' });
  return { problems, array };
}

/** A list of numbers, with a range or a domain for its members (#86). Undefined with a problem. */
function numberListInput(r: Input, value: Expr, { constraint, lists, typed }: Allowed, types: DocumentTypes, problems: Diagnostic[]): Input | undefined {
  const bounds = resolveBounds(r, types, problems);
  checkDefinitionSize(r, [value, ...boundsOf(bounds), ...lists], problems);
  if (problems.length) return undefined;
  const cell: ArrayCell = {};
  types.defineArray(r.name, typed ? 'array' : 'unknown', cell);
  return { ...r, default: value, ...bounds, ...(constraint ? { constraint } : {}), cell };
}

/** Any other record or array, whose leaves are checked one by one and then put together again (input-template.ts). `refined`: `result` with the types that only its domain shows. Undefined with a problem. */
function templateInput(r: Input, result: Structure, refined: Structure, { constraint, lists, typed }: Allowed, from: Domain | undefined, types: DocumentTypes, problems: Diagnostic[]): Input | undefined {
  const record = result.t === 'record', strings = refined.t === 'array' && arrayType(refined) === 'strings';
  if (record) tooManyFields(r.name, result, problems);
  const domain = record ? domainOf(result.shape, from, problems) : strings ? domainOf('string', from, problems) : undefined;
  if (r.domain && !record && !strings) problems.push({ severity: 'error', span: r.domain.span, message: 'a domain cannot constrain a structured array input' });
  if (r.range) problems.push({ severity: 'error', span: r.range.min.span,
    message: record ? 'a numeric range cannot constrain a record input' : 'a numeric range cannot constrain a structured array input' });
  const template = !problems.length && inputTemplate(r.name, refined, typed ? constraint : undefined, problems);
  if (!template || problems.length) return undefined;
  checkDefinitionSize(r, [...template.leaves.map(([, e]) => e), ...(domain ? [domain] : []), ...lists], problems);
  if (problems.length) return undefined;
  types.define(r.name, typed ? template.type : 'unknown');
  if (typed) for (const [path, entry] of template.arrays) types.defineArray(path, entry.type, entry.cell);
  return { ...r, template, ...(domain ? { domain } : {}), ...(constraint ? { constraint } : {}) };
}

function numberInput(r: Input, result: Resolved, types: DocumentTypes, problems: Diagnostic[]): Input | Failure {
  if (r.constraint && r.constraint.kind !== 'number')
    problems.push({ severity: 'error', span: r.default.span, message: 'a structured input constraint requires a matching array or record literal' });
  const computed = result.t === 'array';
  if (computed) problems.push({ severity: 'error', span: r.default.span, message: 'an array input\'s default is written as a list of constants, such as [10, 20] or []' });
  const value = computed ? r.default : types.number(r.default, problems);
  const bounds = resolveBounds(r, types, problems);
  checkDefinitionSize(r, [value, ...boundsOf(bounds)], problems);
  if (problems.length) return { problems, array: computed };
  types.define(r.name, 'number');
  return { ...r, default: value, ...bounds };
}

type NumberBounds = Pick<Input, 'range' | 'domain'>;
const boundsOf = ({ range, domain }: NumberBounds): Expr[] => [...(range ? [range.min, range.max] : []), ...(domain ? [domain] : [])];

function resolveBounds(r: Input, types: DocumentTypes, problems: Diagnostic[]): NumberBounds {
  const range = r.range && { min: types.number(r.range.min, problems), max: types.number(r.range.max, problems) };
  const domain = r.domain && numberDomain(r.domain, types, problems);
  return { ...(range ? { range } : {}), ...(domain ? { domain } : {}) };
}

/** A finite domain (#566): an array of numbers, written as a literal or read from a name. */
function numberDomain(e: Expr, types: DocumentTypes, problems: Diagnostic[]): Expr {
  const { result, problems: found } = types.resolve(e);
  problems.push(...found);
  if (found.length) return e;
  if (result.t !== 'array') {
    if (result.t !== 'unknown') problems.push({ severity: 'error', span: e.span, message: `a domain is a list of numbers, such as in [10, 15, 20], or a range in a..b; this is ${result.t === 'record' ? 'a record' : result.t === 'string' ? 'a string' : 'a number'}` });
    return e;
  }
  if (result.open) return result.expr;
  const t = arrayType(result);
  if (t === 'empty') problems.push({ severity: 'error', span: e.span, message: 'a domain needs at least one value' });
  else if (t !== 'array') problems.push({ severity: 'error', span: e.span, message: `a domain is a list of numbers; this is an array of ${isRows(t) ? 'records' : t === 'strings' ? 'strings' : 'arrays'}` });
  return result.expr;
}
