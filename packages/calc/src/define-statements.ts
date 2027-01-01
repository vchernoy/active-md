/** Defines the statements of a document in the program, in order: an expression may use only names defined above it, and each name is defined once. */
import type { Assertion } from './assertion-check.js';
import { constant } from './builtins.js';
import { freeNames } from './calls.js';
import { defineInput, type DefinitionTools } from './define-input.js';
import { UNREAD } from './expr-facts.js';
import { MAX_NESTING, nesting } from './expr-nesting.js';
import { createInputConstants } from './input-constants.js';
import { type BlockLines, linePlace } from './line-names.js';
import { createLocalUses } from './local-uses.js';
import type { MissingAnalysis } from './missing.js';
import { isPlaceholder, PLACEHOLDER } from './patterns.js';
import { createProgramDraft, type DraftProgram, type ProgramDraft } from './program-draft.js';
import { functionScope, type Scope } from './references.js';
import { StatementCheck, type Reads } from './statement-check.js';
import type { Statement, StatementOf } from './statement.js';
import type { ArrayNormalizer, Diagnostic, Expr, Limits, Span } from './types.js';

type DefinedDocument = {
  readonly program: DraftProgram;
  readonly diagnostics: readonly Diagnostic[];
  /** The assertions whose names and calls are right, to check once the program is complete. */
  readonly assertions: readonly Assertion[];
};

type DefineOptions = {
  readonly limits: Limits;
  readonly lines: BlockLines;
  readonly bindings: ReadonlyMap<string, ArrayNormalizer> | undefined;
  /** Finds name by name, in document order, where numbers can be missing (#547). Undefined when nothing can be. */
  readonly missing: MissingAnalysis | undefined;
};

export function defineStatements(statements: readonly Statement[], { limits, lines, bindings, missing }: DefineOptions): DefinedDocument {
  const diagnostics: Diagnostic[] = [];
  const draft = createProgramDraft({ firstAt: firstPlaces(statements), lines });
  const uses = createLocalUses(warning => { diagnostics.push(warning); });
  const tools: DefinitionTools = {
    draft, missing, uses, bindings, constants: createInputConstants(draft, limits),
    report(found, name) { for (const d of found) diagnostics.push({ ...d, name }); },
  };
  const assertions: Assertion[] = [];
  const documentLocals = new Map<string, Span>();
  for (const s of statements) {
    // A local of a host's module must not take the place of the document's own local of that name (#783).
    const locals = lines.modules?.has(s.nameSpan.block) ? new Map<string, Span>() : documentLocals;
    const check = new StatementCheck(s.name, draft, locals);
    if (s.kind === 'assert') {
      const assertion = s.failed ? undefined : readAssertion(s, check, tools);
      // It defines no name, so nothing else would tell its problems.
      diagnostics.push(...check.warnings, ...check.problems);
      if (assertion) assertions.push(assertion);
    } else define(s, check, tools);
  }
  const withdrawn = uses.withdrawn();
  return { program: draft.finish(), diagnostics: diagnostics.filter(d => !withdrawn.has(d)), assertions };
}

/** Where each name is first defined, so "used before it is defined" can say where. */
function firstPlaces(statements: readonly Statement[]): ReadonlyMap<string, Span> {
  const places = new Map<string, Span>();
  for (const s of statements) if (!places.has(s.name)) places.set(s.name, s.nameSpan);
  return places;
}

function define(s: Exclude<Statement, { kind: 'assert' }>, check: StatementCheck, tools: DefinitionTools): void {
  const { draft, report } = tools;
  const prior = draft.names.get(s.name);
  const own = s.kind === 'broken' ? [s.error, ...(s.more ?? [])] : [];
  if (prior) return report([{ severity: 'error', message: `"${s.name}" is already defined ${linePlace(prior.span, s.nameSpan, draft.lines)}; each name is defined once`, span: s.nameSpan }, ...own], s.name);
  if (constant(s.name) !== undefined) report([{ severity: 'warning', message: `"${s.name}" shadows the built-in constant`, span: s.nameSpan }], s.name);
  switch (s.kind) {
    case 'input': return defineInput(s, check, tools);
    case 'value': return defineValue(s, check, tools);
    case 'array': return defineArray(s, check, tools);
    case 'function': return defineFunction(s, check, tools);
    case 'record': return draft.addRecord(s.name, s.nameSpan, s.shape, s.nested);
    case 'broken': return addBroken(s, s.function ? 'function' : s.array ? 'array' : 'value', own, tools);
  }
}

function addBroken(s: Statement, kind: 'function' | 'array' | 'value', problems: readonly Diagnostic[], { draft, report }: DefinitionTools): void {
  report(problems, s.name);
  draft.addBroken(s.name, kind, s.nameSpan, problems);
}

/** The document names behind what a statement without an error reads; its other names are built-in constants. */
const documentReads = ({ refs, calls }: Reads, draft: ProgramDraft): Set<string> => freeNames([...refs.keys()].filter(ref => draft.names.has(ref)), calls, draft);

/** An assertion (#553), ready to check; undefined with a problem, and when a name it reads has an error: that error is already reported. */
function readAssertion(s: StatementOf<'assert'>, check: StatementCheck, { draft, missing }: DefinitionTools): Assertion | undefined {
  const reads = check.read(s.expr);
  check.checkNames(reads);
  check.checkCalls(reads);
  const expr = draft.bind(s.expr);
  check.checkNesting(expr, reads);
  if (!check.problems.length && missing) check.problems.push(...missing.require(expr, 'an assertion needs a number'));
  if (check.problems.length || [...documentReads(reads, draft)].some(draft.isBroken)) return undefined;
  return { expr, span: s.span, ...(s.message === undefined ? {} : { message: s.message }) };
}

/** An array (#376). Its uses read its expression, so that expression's names and calls are checked here, once. */
function defineArray(s: StatementOf<'array'>, check: StatementCheck, tools: DefinitionTools): void {
  const { draft, missing, uses, report } = tools;
  const reads = check.read(s.expr, uses.of(s.name));
  report(check.warnings, s.name);
  check.checkCalls(reads);
  check.checkArrayNames(reads);
  // Nothing can be added to an array later (single assignment), so `xs = []` stays empty (#388).
  // Private module defaults and bindings can be replaced by a call override.
  if (s.expr.kind === 'array' && !s.expr.items.length && !s.record && !s.name.includes('::'))
    report([{ severity: 'warning', span: s.span, message: `"${s.name}" is always an empty array; [] is useful as a branch, such as if c then xs else []` }], s.name);
  if (check.problems.length) return addBroken(s, 'array', check.problems, tools);
  // Calls bind to the functions visible here, and every use shares this one expression.
  const expr = draft.bind(s.expr);
  draft.addArray(s.name, s.nameSpan, s.type, s.cell, expr, freeNames(reads.refs.keys(), reads.calls, draft));
  if (missing) report(missing.define(s.name, expr, bindingNeed(s.name)), s.name);
}

function defineValue(s: StatementOf<'value'>, check: StatementCheck, tools: DefinitionTools): void {
  const { draft, missing, uses, report } = tools;
  const reads = check.read(s.expr, uses.of(s.name));
  report(check.warnings, s.name);
  check.checkNames(reads);
  check.checkCalls(reads);
  const expr = draft.bind(s.expr);
  check.checkNesting(expr, reads);
  if (check.problems.length) return addBroken(s, 'value', check.problems, tools);
  draft.addValue({ ...s, expr }, documentReads(reads, draft));
  if (missing) report(missing.define(s.name, expr, bindingNeed(s.name)), s.name);
}

/** Why the value bound to a module's input (`order::price`, #611) must be present (#547); undefined for any other name. */
function bindingNeed(name: string): string | undefined {
  const at = name.indexOf('::');
  return at < 0 || name.includes('::default::') ? undefined : `the input "${name.slice(at + 2)}" of ${name.slice(0, at)} needs a value`;
}

function defineFunction(s: StatementOf<'function'>, check: StatementCheck, tools: DefinitionTools): void {
  const { draft, missing, uses, report } = tools;
  const scope = functionScope(s, check.problems);
  const reads = check.read(s.body, uses.of(s.name, s.patternNames), scope);
  report([...check.warnings, ...unusedParameters(s, scope)], s.name);
  check.checkNames(reads);
  check.checkCalls(reads, true);
  const body = draft.bind(s.body);
  const depth = nesting(body, new Map(s.params.map(param => [param, 0])));
  if (!check.problems.length && depth > MAX_NESTING) check.problems.push({ severity: 'error', span: s.nameSpan, message: `${s.name} nests too deeply with the functions it calls (${depth} levels, limit ${MAX_NESTING})` });
  if (check.problems.length) return addBroken(s, 'function', check.problems, tools);
  const fn = {
    name: s.name, params: s.params.map(authoredParameter), binders: s.params, paramSpans: s.paramSpans, body, span: s.span, free: documentReads(reads, draft), depth,
    ...(s.signature ? { signature: s.signature } : {}), ...(s.declaredParams?.length ? { moduleInputs: s.declaredParams.length } : {}),
  };
  draft.addFunction(fn, s.nameSpan);
  if (missing) report(missing.defineFunction(fn), s.name);
}

/** A parameter as its author wrote it: a pattern has a hidden name instead (#842). */
const authoredParameter = (name: string): string => !name.startsWith(UNREAD) ? name : isPlaceholder(name) ? PLACEHOLDER : '{ … }';

/** Parameters that the body doesn't read. A repeated one is an error already; hidden ones aren't written by the author. */
function unusedParameters(s: StatementOf<'function'>, scope: Scope): Diagnostic[] {
  return s.params.flatMap((param, i) => {
    const span = s.paramSpans[i]!;
    if (param.startsWith('$') || param.startsWith(UNREAD) || scope.used.has(param) || scope.names.get(param) !== span) return [];
    return [{ severity: 'warning' as const, span, message: `the parameter "${param}" is not used by ${s.name}` }];
  });
}
