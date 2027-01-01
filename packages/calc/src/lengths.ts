import { isStackOverflow } from './evaluation-error.js';
import { LengthAnalysis } from './length-analysis.js';
import { hasCheck, hasIndex } from './length-checks.js';
import type { LengthRange } from './length-values.js';
import { programWorld } from './length-world.js';
import type { Diagnostic, Expr, Program } from './types.js';

/** What the length analysis (CALC-NESTED "Lengths") answers about a program: the lengths of its arrays, and the problems it finds where they are used. */
export type { LengthRange } from './length-values.js';

/**
 * Last resort: the analysis bounds its own nesting, but a host can call from deep in its
 * own stack. An analysis that runs out of stack knows nothing more, and never throws for it.
 */
function unlessOverflow<T>(run: () => T, otherwise: () => T): T {
  try { return run(); }
  catch (e) {
    if (!isStackOverflow(e)) throw e;
    return otherwise();
  }
}

const analyses = new WeakMap<Program, LengthAnalysis>();
/** One shared analysis per program, for `lengthOf` questions about its names. */
function analysisOf(program: Program): LengthAnalysis {
  let a = analyses.get(program);
  if (!a) analyses.set(program, a = new LengthAnalysis(programWorld(program), { budget: 100_000 }));
  return a;
}

/** The lengths a document array name can have (an array name, a record's array field such as `b.rates`, or an array input). */
export function lengthOf(program: Program, name: string): LengthRange | undefined {
  if (program.names.get(name)?.kind !== 'array' || program.broken.has(name)) return undefined;
  // The shared analysis is left half done by an overflow: the next question starts a new one.
  return unlessOverflow(() => analysisOf(program).lengthOfName(name), () => { analyses.delete(program); return undefined; });
}

/**
 * The lengths of a `rows=` expression (CALC-NESTED "Lengths"). An array input holds what its checkbox
 * group offers, which calc doesn't see: up to MAX_ARRAY_INPUT_LENGTH members is too loose to warn
 * about a limit, so a length that comes from one has no bound here.
 */
export function possibleLength(program: Program, e: Expr): LengthRange | undefined {
  const r = unlessOverflow(() => new LengthAnalysis(programWorld(program)).lengthAndSource(e), () => undefined);
  return r && !r.loose ? r.range : undefined;
}

/**
 * The checks over a whole program (CALC-NESTED "Checks"): errors for indexes always outside, warnings for ones
 * that can be, and for `mean`, `min` or `max` of an array that can be empty.
 */
export function checkLengths(program: Program, budget = 200_000): Diagnostic[] {
  if (!program.definitions.some(d => d.kind === 'value' && hasCheck(d.expr)) && ![...(program.arrays?.values() ?? [])].some(hasCheck)
    && ![...(program.functions?.values() ?? [])].some(f => hasCheck(f.body))) return [];
  const a = new LengthAnalysis(programWorld(program), { budget, check: 'all' });
  // The problems found before running out of stack stand: each is about one place.
  return unlessOverflow(() => {
    for (const fn of program.functions?.values() ?? []) if (hasIndex(fn.body)) a.analyseFunction(fn);
    // In document order, so each name's analysis finds the names it reads already done.
    for (const [name, info] of program.names) if (info.kind === 'array' || info.kind === 'value') a.doc(name);
    for (const d of program.definitions) if (d.kind === 'value') a.doc(d.name);
    return a.diagnostics;
  }, () => a.diagnostics);
}

/** Index checks over one expression in document scope, such as an assertion's (#553), with the same wording as `checkLengths`. */
export function checkIndexes(program: Program, e: Expr, budget = 200_000): Diagnostic[] {
  if (!hasIndex(e)) return [];
  const a = new LengthAnalysis(programWorld(program), { budget, check: 'indexes' });
  return unlessOverflow(() => { a.lengthAndSource(e); return a.diagnostics; }, () => a.diagnostics);
}
