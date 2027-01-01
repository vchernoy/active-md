/** Parses an expression that a host evaluates against a finished program: a binding such as `:value[expr]`, or a part of a row generator. */
import { asNumber } from './as-number.js';
import { constant } from './builtins.js';
import { bindCalls, checkCalls, checkNesting, freeNames } from './calls.js';
import { ExprParser } from './expression-parser.js';
import type { Signatures } from './infer.js';
import { tokenize } from './lexer.js';
import { missingIn, PRESENT } from './missing.js';
import { ParseError } from './parse-error.js';
import { toExpr } from './record-form.js';
import { countNodes, MAX_RESOLVED_NODES } from './record-limits.js';
import { resolveRecords } from './records.js';
import { collectRefs, functionAsValue, unknownName, type Call } from './references.js';
import type { DocTypes } from './resolve-scope.js';
import { arrayType, type Resolved } from './resolved.js';
import { rewriteNames } from './rewrite-names.js';
import { isArrays, isRows, type Type } from './shapes.js';
import { simplifyExpression } from './simplify.js';
import { DEFAULT_LIMITS, type Diagnostic, type Expr, type Limits, type Program, type Shape, type Span } from './types.js';

/**
 * Parse a single expression (for bindings such as :value[expr] or {{expr}}) against a program's names. A
 * number that can be missing (#547) is an error unless the host says with `missing` that it can show one;
 * `missing` in the result is then set when it can be.
 */
export function parseExpression(program: Program, text: string, id = 'expression', limits: Limits = DEFAULT_LIMITS, constants?: ReadonlyMap<string, number>, display = false, missing = false):
  { expr?: Expr; string?: true; missing?: true; deps: ReadonlySet<string>; sourceDeps: ReadonlySet<string>; diagnostics: Diagnostic[] } {
  const fail = (diagnostics: Diagnostic[], deps: ReadonlySet<string> = new Set()) => ({ deps, sourceDeps: deps, diagnostics });
  const read = readExpression(program, text, id, limits);
  if (read instanceof ParseError) return fail([asDiagnostic(read)]);
  // Records (#298): a binding shows a number, so a record must be read through a field.
  const { result, problems } = resolveRecords(read, documentTypes(program, constants), { sigs: signaturesOf(program), arrays: arraysOf(program, constants) });
  const string = display && result.t === 'string';
  let expr = string ? result.expr : asNumber(result, problems);
  checkExpressionSize(expr, problems);
  if (problems.length) return fail(problems);
  // Hosts show a binding's first diagnostic as its error, so unused-local warnings are not returned here.
  const diagnostics: Diagnostic[] = [];
  const reads = readNames(expr, diagnostics);
  // Scoped constants shadow program names, but not block locals: substitute only free references, after scope checks.
  if (constants && !diagnostics.length) {
    const substituted = substitute(expr, constants);
    if (substituted instanceof ParseError) return fail([asDiagnostic(substituted)]);
    expr = substituted;
    for (const ref of constants.keys()) reads.refs.delete(ref);
  }
  const { bound, deps: sourceDeps } = bindNames(program, expr, reads, diagnostics);
  if (diagnostics.length) return fail(diagnostics, sourceDeps);
  const checked = missingIn(program, text)?.expression(bound, missing ? {} : { need: 'a value is needed here' });
  if (checked?.diagnostics.length) return fail(checked.diagnostics, sourceDeps);
  const prepared = simplifyExpression(program, bound);
  return { expr: prepared.expr, ...(string ? { string: true as const } : {}), ...(checked && checked.value !== PRESENT ? { missing: true as const } : {}), deps: prepared.deps, sourceDeps, diagnostics };
}

/** What a row expression is (#365): a number, a record of this shape, or unknown (it reads a name with an error). */
export type RowType = 'number' | 'unknown' | Shape;

type RowOptions = {
  id?: string;
  limits?: Limits;
  /** Binds a name (`row`) to a value of this type at run time. `conflict`: the message for reading it where it can't be read. */
  scope?: { name: string; type: RowType; conflict?: string };
  /** The result may be a record (the `from` and `next` expressions). */
  record?: boolean;
  /** The result must be an array (the `rows` expression, #517). */
  array?: boolean;
  /** The result may be a string. */
  display?: boolean;
  /** The message for a free reference to that name when nothing binds it. */
  unbound?: { name: string; message: string };
};

/**
 * Parse one expression of a row generator (#365) against a program's names. `scope` binds a name
 * (`row`) to a value of the given type at run time; block locals shadow it, and it shadows a
 * document name of the same name. With `record`, the result may be a record: it is returned as one
 * run-time record expression, with its type. Without, it must be a number. With `array`, the
 * result must be an array, and `type` is its element type ('unknown' for `[]`).
 *
 * The expression is not simplified: it is evaluated as written, with calls bound to their
 * functions, and its dependencies are every document name it can read.
 */
export function parseRowExpression(program: Program, text: string, options: RowOptions = {}):
  { expr?: Expr; string?: true; type: RowType; deps: ReadonlySet<string>; diagnostics: Diagnostic[] } {
  const { id = 'row', limits = DEFAULT_LIMITS, scope, unbound } = options;
  const fail = (diagnostics: Diagnostic[]) => ({ type: 'unknown' as const, deps: new Set<string>(), diagnostics });
  const read = readExpression(program, text, id, limits);
  if (read instanceof ParseError) return fail([asDiagnostic(read)]);
  // Array-valued document names (#376) are typed as arrays, as in bindings, so a row or a cell that reads
  // one gets the array message ("use sum(…), …") rather than "unknown name" (#378 integration).
  const { result, problems } = resolveRecords(read, documentTypes(program), { sigs: signaturesOf(program), arrays: arraysOf(program), ...(scope ? { scoped: new Map<string, Type>([[scope.name, scope.type]]) } : {}) });
  if (options.array && result.t === 'array' && arrayType(result) === 'strings')
    return fail([{ severity: 'error', span: read.span, message: 'rows needs numbers or records; wrap each string in a record' }]);
  const { expr, type, string } = options.array ? rowSource(result, read.span, problems) : rowValue(result, options, problems);
  checkExpressionSize(expr, problems);
  if (problems.length) return fail(problems);
  const diagnostics: Diagnostic[] = [];
  const reads = readNames(expr, diagnostics);
  // A free reference to the scoped name is the bound value, not a document name.
  if (scope) {
    const span = reads.refs.get(scope.name);
    if (span && scope.conflict) diagnostics.push({ severity: 'error', message: scope.conflict, span });
    reads.refs.delete(scope.name);
  } else if (unbound && reads.refs.has(unbound.name) && !program.names.has(unbound.name))
    diagnostics.push({ severity: 'error', message: unbound.message, span: reads.refs.get(unbound.name)! });
  const { bound, deps } = bindNames(program, expr, reads, diagnostics, unbound?.name);
  addArrayReads(program, deps);
  if (diagnostics.length) return { type, deps, diagnostics };
  return { expr: bound, ...(string ? { string } : {}), type, deps, diagnostics };
}

type RowResult = { expr: Expr; type: RowType; string?: true };

function rowValue(result: Resolved, { record, display }: RowOptions, problems: Diagnostic[]): RowResult {
  if (result.t === 'record' && record) return { expr: toExpr(result), type: result.shape };
  if (result.t === 'string' && display) return { expr: result.expr, type: 'number', string: true };
  return { expr: asNumber(result, problems), type: result.t === 'unknown' ? 'unknown' : 'number' };
}

/** The `rows` expression: an array of numbers or of records, with the type of its elements. */
function rowSource(result: Resolved, span: Span, problems: Diagnostic[]): RowResult {
  const fail = (message: string): RowResult => {
    problems.push({ severity: 'error', span, message });
    return { expr: { kind: 'num', value: 0, span }, type: 'number' };
  };
  if (result.t === 'unknown') return { expr: result.expr, type: 'unknown' };
  if (result.t !== 'array') return fail(`rows needs an array of rows, such as a scan result; this is ${result.t === 'record' ? 'a record' : result.t === 'string' ? 'a string' : 'a number'}`);
  const t = arrayType(result);
  // A table row is a number or a record (milestone 4c): name a reduction of each element instead.
  if (isArrays(t)) return fail('rows needs an array of numbers or of records; this is an array of arrays: give each row a number or a record, such as for row in … do { total: sum(row) }');
  return { expr: result.expr, type: isRows(t) ? t.rows : t === 'empty' ? 'unknown' : 'number' };
}

/** Newlines continue a one-line binding, except inside a block, where they separate statements. */
function readExpression(program: Program, text: string, id: string, limits: Limits): Expr | ParseError {
  let braces = 0;
  const tokens = tokenize(id, text).filter(t => {
    if (t.t === 'op' && t.value === '{') braces++;
    else if (t.t === 'op' && t.value === '}') braces = Math.max(0, braces - 1);
    return t.t !== 'nl' || braces > 0;
  });
  const p = new ExprParser(tokens, { maxDepth: limits.maxDepth, calculators: program.moduleCalls, locale: program.locale });
  try {
    const expr = p.expr();
    return p.atEnd() ? expr : new ParseError('unexpected text after the expression', p.peek().span);
  } catch (e) {
    if (e instanceof ParseError) return e;
    throw e;
  }
}

const asDiagnostic = (e: ParseError): Diagnostic => ({ severity: 'error', message: e.message, span: e.span });

/** The types of a program's names. `constants`: the host's own numbers, which hide them. */
const documentTypes = (program: Program, constants?: ReadonlyMap<string, number>): DocTypes => name => constants?.has(name) ? 'number'
  : program.records?.get(name)
    ?? (program.strings?.has(name) ? 'string' : arrayTypeOf(program, name))
    ?? (program.broken.has(name) || program.untyped?.has(name) ? 'unknown' : program.names.has(name) ? (program.names.get(name)!.kind === 'function' ? 'unknown' : 'number') : undefined);

/** The type of a document array name (#376, #507): of numbers, of records of its element shape, or of arrays (CALC-NESTED milestone 4c). */
function arrayTypeOf(program: Program, name: string): Type | undefined {
  if (!program.arrays?.has(name)) return undefined;
  const rows = program.rowShapes?.get(name);
  const of = program.nestedArrays?.get(name);
  return rows ? { rows } : of ? { of } : program.stringArrays?.has(name) ? 'strings' : program.emptyArrays?.has(name) ? 'empty' : 'array';
}

const arraysOf = (program: Program, constants?: ReadonlyMap<string, number>) => (name: string): { expr: Expr } | undefined => {
  const expr = constants?.has(name) ? undefined : program.arrays?.get(name);
  return expr ? { expr } : undefined;
};

/** The signatures of a program's functions. */
const signaturesOf = (program: Program): Signatures => fn => program.functions?.get(fn)?.signature ?? (program.names.get(fn)?.kind === 'function' ? null : undefined);

function checkExpressionSize(expr: Expr, problems: Diagnostic[]): void {
  if (!problems.length && countNodes([expr]) > MAX_RESOLVED_NODES)
    problems.push({ severity: 'error', span: expr.span, message: `the expression is too large once its record fields are resolved (more than ${MAX_RESOLVED_NODES} steps)` });
}

/** `expr` with the host's numbers in place of their names. */
function substitute(expr: Expr, constants: ReadonlyMap<string, number>): Expr | ParseError {
  try {
    return rewriteNames(expr, { ref(e) {
      const value = constants.get(e.name);
      if (value === undefined) return e;
      if (!Number.isFinite(value)) throw new ParseError('scoped constant must be finite', e.span);
      return { kind: 'num', value, span: e.span };
    } });
  } catch (e) {
    if (e instanceof ParseError) return e;
    throw e;
  }
}

type NamesRead = { refs: Map<string, Span>; locals: Map<string, Span>; calls: Call[] };

function readNames(expr: Expr, diagnostics: Diagnostic[]): NamesRead {
  const reads: NamesRead = { refs: new Map(), locals: new Map(), calls: [] };
  collectRefs(expr, reads.refs, diagnostics, { locals: reads.locals, calls: reads.calls });
  return reads;
}

/** Checks the names and calls of `expr` and links the calls. `deps`: the program's names that it reads. `reported`: an unknown name that has its message already. */
function bindNames(program: Program, expr: Expr, { refs, locals, calls }: NamesRead, diagnostics: Diagnostic[], reported?: string): { bound: Expr; deps: Set<string> } {
  for (const [ref, span] of refs) {
    const info = program.names.get(ref);
    if (!info && constant(ref) !== undefined) refs.delete(ref);
    else if (!info && ref !== reported) diagnostics.push({ severity: 'error', message: unknownName(ref, span, locals, program), span });
    else if (info?.kind === 'function') diagnostics.push({ severity: 'error', message: functionAsValue(ref), span });
  }
  checkCalls(calls, program, diagnostics);
  const bound = bindCalls(expr, program);
  if (!diagnostics.length) checkNesting(bound, calls, diagnostics);
  return { bound, deps: freeNames(refs.keys(), calls, program) };
}

/**
 * Array names have no session result of their own. Subscribe to the document names their definition reads, including arrays
 * reached through a called function, so input changes redraw rows.
 */
function addArrayReads(program: Program, deps: Set<string>): void {
  const seen = new Set<string>();
  for (const name of deps) {
    const array = program.arrays?.get(name);
    if (!array || seen.has(name)) continue;
    seen.add(name);
    const { refs, calls } = readNames(array, []);
    for (const dep of freeNames(refs.keys(), calls, program)) deps.add(dep);
  }
}
