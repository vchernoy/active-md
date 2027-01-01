import { analyseArray, analyseFor, analyseIndex, analyseLoop } from './length-arrays.js';
import { analyseCoalesce, analyseIf } from './length-branches.js';
import { analyseCall } from './length-calls.js';
import { createChecks } from './length-checks.js';
import { eachOf, EMPTY } from './length-deps.js';
import { DocumentLengths } from './length-documents.js';
import { analyseArrayRef, analyseBlock, analyseRef } from './length-names.js';
import { Nesting } from './length-nesting.js';
import { analyseBinary, analyseNegative, analyseNot } from './length-operators.js';
import { analyseField, analyseRecord, analyseWith } from './length-records.js';
import { LengthReports } from './length-reports.js';
import type { Analysis, Rule } from './length-rule.js';
import { Env, type Place } from './length-scope.js';
import { known, point, str, toRange, type LengthRange, type Value } from './length-values.js';
import { Work } from './length-work.js';
import type { World } from './length-world.js';
import type { Diagnostic, Expr, UserFunction } from './types.js';

/** Which rule analyses each kind of expression. */
const RULES: { readonly [K in Expr['kind']]: Rule<K> } = {
  num: e => point(e.value),
  str: () => str(true),
  // Neither has a value: a missing number (#547), and an element left out.
  none: () => undefined,
  skip: () => undefined,
  ref: analyseRef,
  arrayRef: analyseArrayRef,
  block: analyseBlock,
  neg: analyseNegative,
  not: analyseNot,
  bin: analyseBinary,
  coalesce: analyseCoalesce,
  if: analyseIf,
  call: analyseCall,
  record: analyseRecord,
  field: analyseField,
  with: analyseWith,
  array: analyseArray,
  for: analyseFor,
  loop: analyseLoop,
  index: analyseIndex,
};

export type AnalysisOptions = {
  /** Abstract evaluation steps for the whole analysis; past it, everything is unknown. */
  budget?: number;
  /** Collect the checks (CALC-NESTED "Checks"): of indexes, or also of `mean`, `min` and `max` of an empty array (#547). */
  check?: 'indexes' | 'all';
  /** Names that are block locals or parameters where the analysed expression is (unknown values). */
  opaque?: Iterable<string>;
};

/**
 * The analysis is an abstract evaluation of calc expressions (CALC-NESTED "Lengths"): each
 * expression gets an abstract value (`Value`). It follows literals, `range`, `for`, `scan`, `if`, blocks, names,
 * record fields, array elements, function calls (the body, with the arguments' values; there is
 * no recursion in calc, and a guard stops it anyway) and array inputs (from 0 to
 * MAX_ARRAY_INPUT_LENGTH members). Anything it can't follow is unknown.
 */
export class LengthAnalysis {
  private readonly work: Work;
  private readonly reports = new LengthReports();
  private readonly value: Analysis['value'];
  private readonly nesting: Nesting;
  private readonly documents: DocumentLengths;
  /** Document scope. */
  private readonly root: Place;

  constructor(world: World, { budget = 10_000, check, opaque = [] }: AnalysisOptions = {}) {
    const work = this.work = new Work(budget);
    // Not `this.value = (e, at) => …`: V8 makes a function written there in old space, where it keeps its analysis and
    // the program until a full collection. Generated programs took 20% more time to parse with that.
    const value: Analysis['value'] = (e, at) => {
      if (!nesting.enter(at.depth)) return undefined;
      try { return (RULES[e.kind] as Rule<Expr['kind']>)(e, at, cx); } finally { nesting.leave(); }
    };
    this.value = value;
    const nesting = this.nesting = new Nesting(work, value);
    this.root = { env: Env.of([...opaque].map(name => [name, known(undefined)]), work), guards: EMPTY, depth: 0, fns: new Set() };
    const documents = this.documents = new DocumentLengths(world, value, nesting, work, this.root);
    const cx: Analysis = { value, work, nesting, documents, checks: createChecks(check, this.reports, value, work) };
  }

  /** What the checks have found so far, in the order it was found. */
  get diagnostics(): Diagnostic[] { return this.reports.diagnostics; }

  /** The length of an expression in document scope, and whether it comes from an array input (whose members calc doesn't see). */
  lengthAndSource(e: Expr): { range: LengthRange; loose: boolean } | undefined {
    const v = this.expression(e);
    const range = toRange(v);
    return range && v?.k === 'arr' ? { range, loose: !!v.len?.loose } : undefined;
  }
  /** The length of a document array name. */
  lengthOfName(name: string): LengthRange | undefined { return toRange(this.doc(name)); }
  /** A document name: a value or an array, analysed once in document scope. */
  doc(name: string): Value | undefined { return this.nesting.start(() => this.documents.read(name)); }
  /** Whether `e` (in document scope) is an array of one known length whose evaluation can't fail: then `len(e)` is that number. */
  constantLength(e: Expr): number | undefined {
    const v = this.expression(e);
    return v?.k === 'arr' && v.safe && v.len && v.len.min === v.len.max && !v.len.loose ? v.len.min : undefined;
  }
  /** Analyse a function body on its own, its parameters unknown (for the checks that don't depend on them). */
  analyseFunction(fn: UserFunction): void {
    const env = Env.of(fn.binders.map(p => [p, known(undefined)]), this.work, this.root.env);
    this.nesting.start(() => this.value(fn.body, { ...this.root, env, guards: eachOf(undefined), fns: new Set([fn.name]), owner: fn.name }));
  }
  private expression(e: Expr): Value | undefined { return this.nesting.start(() => this.value(e, this.root)); }
}
