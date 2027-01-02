import { Budget } from './budget.js';
import { isStackOverflow } from './evaluation-error.js';
import { callsFunction, nesting } from './expr-nesting.js';
import { references } from './free-names.js';
import { arrayInputDeclarations } from './length-world.js';
import { findSharedCalls, readPath } from './shared-calls.js';
import type { Rule, Simplification } from './simplification.js';
import { simplifyArray, simplifyArrayRef, simplifyFor, simplifyIndex, simplifyLoop } from './simplify-arrays.js';
import { simplifyCall } from './simplify-calls.js';
import { scalar, scalarOf, type Fact, type Facts } from './simplify-facts.js';
import { createFunctionCopies, type PreparedFunctions } from './simplify-functions.js';
import { simplifyBlock, simplifyRef } from './simplify-names.js';
import { simplifyBinary, simplifyCoalesce, simplifyIf, simplifyUnary } from './simplify-operators.js';
import { simplifyField, simplifyRecord, simplifyWith } from './simplify-records.js';
import { createVisits } from './simplify-visits.js';
import { cost } from './static-cost.js';
import { DEFAULT_LIMITS, type Definition, type Expr, type Program } from './types.js';

type Simplified = { expr: Expr; deps: ReadonlySet<string>; constant?: number };
/** What is proven of a program's names, and its functions prepared against that: shared by its definitions and bindings. */
const facts = new WeakMap<Program, Facts>();
const preparedFunctions = new WeakMap<Program, PreparedFunctions>();

/**
 * An expression with what is constant worked out, and its source beside it for the cases where only the source will
 * do: a tight budget, or a name it read that fails.
 */
function simplify(source: Expr, known: Facts, names: Program['names'], budget: Budget, prepared: PreparedFunctions = new Map()): Simplified {
  const visited = simplifier(known, names, budget, prepared)(source);
  // A `for` names its own array `source`, the field the preparation below sets: give it an empty block to sit in.
  const simplified: Expr = visited.kind === 'for' ? { kind: 'block', defs: [], result: visited, span: visited.span, steps: 0 } : visited;
  // The original is a fallback for tight budgets or failed referenced names.
  // This preserves step-limit errors and dependency errors, even after a ref
  // to a compile-time constant has disappeared from the live dependency graph.
  // A call may fold away nesting the source would reach: keep the bound to check against the host's limit.
  const expr: Expr = { ...simplified, source, sourceCost: cost(source), guards: [...references(source)], ...(callsFunction(source) ? { sourceDepth: nesting(source, new Map()) } : {}) };
  return { expr, deps: references(simplified), ...(simplified.kind === 'num' ? { constant: simplified.value } : {}) };
}

/** Which rule simplifies each kind of expression. */
const RULES: { readonly [K in Expr['kind']]: Rule<K> } = {
  num: e => e,
  str: e => e,
  none: e => e,
  skip: e => e,
  ref: simplifyRef,
  arrayRef: simplifyArrayRef,
  block: simplifyBlock,
  neg: simplifyUnary,
  not: simplifyUnary,
  coalesce: simplifyCoalesce,
  bin: simplifyBinary,
  if: simplifyIf,
  call: simplifyCall,
  field: simplifyField,
  record: simplifyRecord,
  with: simplifyWith,
  array: simplifyArray,
  for: simplifyFor,
  loop: simplifyLoop,
  index: simplifyIndex,
};

/** Simplifies an expression, and those inside it, by the rules for their kinds. A step each. */
function simplifier(known: Facts, names: Program['names'], budget: Budget, prepared: PreparedFunctions): Simplification['visit'] {
  const visits = createVisits(known, (e, scope) => {
    budget.step();
    return (RULES[e.kind] as Rule<Expr['kind']>)(e, scope, cx);
  });
  const cx: Simplification = { ...visits, known, names, budget, functions: createFunctionCopies(prepared, visits.visit) };
  return visits.visit;
}

/** Records what a definition proves for the definitions after it. Gives an expression simplified, or undefined when the budget ran out. */
function learn(def: Definition, known: Map<string, Fact>, names: Program['names'], budget: Budget, prepared: PreparedFunctions): Simplified | undefined {
  if (def.kind === 'input') {
    known.set(def.name, def.range ? { range: def.range } : {});
    return undefined;
  }
  let next: Simplified;
  try { next = simplify(def.expr, known, names, budget, prepared); }
  catch (error) {
    if (budget.remaining() >= 0 && !isStackOverflow(error)) throw error;
    known.set(def.name, {});
    return undefined;
  }
  const alias = next.expr.kind === 'ref' ? known.get(next.expr.name)?.range : undefined;
  known.set(def.name, scalar(next.expr) ? { value: scalarOf(next.expr) } : alias ? { range: alias } : {});
  return next;
}

/**
 * The definitions read so far, prepared for the constants in input metadata (#673). `parse` calls the
 * function this gives with the growing list of definitions; each definition is prepared once, when an input
 * after it first needs it, and not again for every later input. That is safe because a definition reads only
 * names defined above it, so nothing added later changes what it proves. Stops when the budget runs out.
 */
export function growingProgram(names: Program['names'], budget: Budget): (definitions: readonly Definition[]) => Program {
  const definitions: Definition[] = [];
  const program: Program = { definitions, inputs: [], names, broken: new Map(), diagnostics: [] };
  const known = new Map<string, Fact>();
  const prepared: PreparedFunctions = new Map();
  facts.set(program, known);
  preparedFunctions.set(program, prepared);
  return source => {
    while (definitions.length < source.length && budget.remaining() >= 0) {
      const def = source[definitions.length]!;
      const next = learn(def, known, names, budget, prepared);
      definitions.push(next && def.kind === 'value' ? { ...def, expr: next.expr, deps: next.deps } : def);
    }
    return program;
  };
}

/** Bounded, conservative preparation; exhaustion leaves valid source expressions intact. */
export function simplifyProgram(program: Program, budget = new Budget(DEFAULT_LIMITS.maxSteps)): Program {
  const known = new Map<string, Fact>();
  for (const [name, { constraint }] of arrayInputDeclarations(program)) {
    if (constraint?.kind === 'array') known.set(name, { size: constraint.size });
  }
  const prepared: PreparedFunctions = new Map();
  // The fields of one record-valued definition read the same call (#351). Each field is
  // still simplified on its own, through a copy of the function reduced to that field, so a field
  // that folds stays a constant and each field keeps its own dependencies. A live field then
  // evaluates through one shared, simplified call instead: the evaluator runs it once per pass
  // and every field reads its record, so work the fields share is done once.
  // The source reads one call too, so the fallbacks to it (a tight budget, a failed name) also run the call once per pass.
  const calls = findSharedCalls(program.definitions);
  const source: Program = calls.definitions.some((d, i) => d !== program.definitions[i]) ? { ...program, definitions: calls.definitions } : program;
  const sharedCall = calls.once(call => simplifyShared(call, known, program.names, budget, prepared));
  const definitions = source.definitions.map(def => {
    const next = learn(def, known, program.names, budget, prepared);
    if (!next || def.kind === 'input') return def;
    const field = scalar(next.expr) ? undefined : calls.fieldOf(def);
    const call = field && sharedCall(field.call);
    if (!call) return { ...def, expr: next.expr, deps: next.deps };
    // simplify() always records the source, its cost and its guards; keep them, and the nesting bound if any.
    const { sourceDepth } = next.expr;
    const expr: Expr = { ...readPath(call, field.path), source: next.expr.source!, sourceCost: next.expr.sourceCost!, guards: next.expr.guards!, ...(sourceDepth !== undefined ? { sourceDepth } : {}) };
    return { ...def, expr, deps: next.deps };
  });
  const result = { ...program, definitions, source };
  facts.set(result, known);
  preparedFunctions.set(result, prepared);
  return result;
}

/** A call simplified for all the definitions that read its fields; undefined when it isn't a call any more, or the budget ran out. */
function simplifyShared(call: Expr, known: Facts, names: Program['names'], budget: Budget, prepared: PreparedFunctions): Expr | undefined {
  try {
    const { source: _s, sourceCost: _c, guards: _g, sourceDepth: _d, ...plain } = simplify(call, known, names, budget, prepared).expr;
    return plain.kind === 'call' ? plain : undefined;
  } catch (error) {
    if (budget.remaining() >= 0 && !isStackOverflow(error)) throw error;
    return undefined;
  }
}

export function simplifyExpression(program: Program, expr: Expr, budget = new Budget(DEFAULT_LIMITS.maxSteps)): Simplified {
  // A program that runs as written has no facts. They are kept all the same: they hold its simplified arrays, which its expressions share.
  let known = facts.get(program);
  if (!known) facts.set(program, known = new Map());
  let prepared = preparedFunctions.get(program);
  if (!prepared) preparedFunctions.set(program, prepared = new Map());
  try { return simplify(expr, known, program.names, budget, prepared); }
  catch (error) {
    if (budget.remaining() >= 0 && !isStackOverflow(error)) throw error;
    return { expr, deps: references(expr) };
  }
}
