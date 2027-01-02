import { analyseArray, analyseFor, analyseIndex, analyseLoop, steadyState } from './missing-arrays.js';
import { analyseCall } from './missing-calls.js';
import { analyseBinary, analyseBlock, analyseCoalesce, analyseField, analyseIf, analyseNot, analyseRecord, analyseWith } from './missing-expressions.js';
import { Functions } from './missing-functions.js';
import { Kept } from './missing-kept.js';
import { clip } from './missing-messages.js';
import { Needs } from './missing-needs.js';
import { Problems } from './missing-problems.js';
import type { Analysis, Rule } from './missing-rule.js';
import { inside, Names, type Place } from './missing-scope.js';
import { DOCUMENT_STEPS, EXPRESSION_STEPS, ranOut, Steps } from './missing-steps.js';
import { elementOf, fieldOf, MISSING, PRESENT, UNSURE, Values, type Missing } from './missing-values.js';
import type { Type } from './shapes.js';
import type { Diagnostic, Expr, Span, UserFunction } from './types.js';

/** Which rule analyses each kind of expression. */
const RULES: { readonly [K in Expr['kind']]: Rule<K> } = {
  num: () => PRESENT,
  str: () => PRESENT,
  skip: () => PRESENT,
  none: () => MISSING,
  ref: (e, at, { names }) => names.read(e.name, at),
  // A document array is read in document scope (#376).
  arrayRef: (e, _at, { names }) => names.readDocument(e.name),
  neg: (e, at, { value }) => value(e.arg, at),
  not: analyseNot,
  bin: analyseBinary,
  coalesce: analyseCoalesce,
  if: analyseIf,
  call: analyseCall,
  block: analyseBlock,
  record: analyseRecord,
  field: analyseField,
  with: analyseWith,
  array: analyseArray,
  index: analyseIndex,
  for: analyseFor,
  loop: analyseLoop,
};

const NOWHERE: Span = { block: '', start: 0, end: 0, line: 1, column: 1 };

/** What an expression that a host compiles can be, unsure when the analysis gave up, and the problems in it. */
type Checked = { value: Missing; diagnostics: Diagnostic[] };

/**
 * Where a number can be missing (#547, DESIGN "Missing numbers").
 *
 * Types say nothing about it: `none` is typed as a number. This is a separate pass over the checked
 * expressions as they were written, before simplification, so its answer never depends on what the
 * simplifier could fold: `if 1 then 5 else none` can be missing. It computes an abstract value for
 * each expression, the places in the value that can hold a missing number, and reports every
 * decision (a condition, a comparison, an index …) that reads one of them.
 *
 * A problem that only the arguments of a call cause is reported at the call. The work is counted in
 * steps; past the limit the analysis gives up, says so once, and treats everything it has not reached
 * as unsure, which no decision and no host accepts.
 */
export class MissingAnalysis {
  private readonly steps = new Steps(DOCUMENT_STEPS);
  private readonly kept = new Kept();
  private readonly cx: Analysis;
  private gaveUp = false;

  /** `modules`: see `Program.modules`. */
  constructor(modules?: readonly string[]) {
    const { steps, kept } = this;
    const value: Analysis['value'] = (e, at) => {
      steps.take();
      return (RULES[e.kind] as Rule<Expr['kind']>)(e, at, cx);
    };
    const names = new Names(steps);
    const cx: Analysis = this.cx = { value, steps, values: new Values(kept, steps), names, needs: new Needs(names, steps, modules), functions: new Functions(value, kept, steps) };
  }

  /** Document names that can be, or hold, a missing number. Any other name is present, or has an error of its own. */
  get names(): ReadonlyMap<string, Missing> { return this.cx.names.ofDocument; }

  /** A value of the document. `need`: it must be present, and why (a binding of a module's input). */
  define(name: string, expr: Expr, need?: string): Diagnostic[] {
    const { value, names, needs } = this.cx;
    const found = this.document(expr.span, at => {
      const v = value(expr, at);
      if (need) { needs.check(expr, v, at, need); return; }
      if (v === PRESENT) return;
      names.define(name, v);
      const from = needs.sourceOf(expr, at);
      if (from !== undefined) names.blame(name, from);
    });
    if (this.gaveUp && !need) names.define(name, UNSURE);
    return found;
  }
  /** A function of the document: the problems its body has whatever the arguments are. */
  defineFunction(fn: UserFunction): Diagnostic[] {
    return this.document(fn.span, at => { this.cx.functions.own(fn, at.problems); });
  }
  /** An expression of the document that must be present, such as an input's default. */
  require(expr: Expr, need: string): Diagnostic[] {
    return this.document(expr.span, at => { this.cx.needs.check(expr, this.cx.value(expr, at), at, need); });
  }

  /** An expression a host compiles, with a step limit of its own. `need`: why it must be present; left out, it can be missing. */
  expression(expr: Expr, { need, scope }: { need?: string; scope?: { name: string; value: Missing } } = {}): Checked {
    let value = UNSURE;
    const diagnostics = this.host(expr.span, root => {
      const at = scope ? inside(root, new Map([[scope.name, scope.value]])) : root;
      value = this.cx.value(expr, at);
      if (need) this.cx.needs.check(expr, value, at, need);
    });
    return { value, diagnostics };
  }
  /** What a value that starts as `first` can be after any number of steps of `next`, which reads it as `name`. `open`: see `steadyState`. */
  steady(first: Missing, next: Expr, name: string, open?: Type): Checked {
    let value = UNSURE;
    const diagnostics = this.host(next.span, at => { value = steadyState(first, next, state => inside(at, new Map([[name, state]])), this.cx, open).state; });
    return { value, diagnostics };
  }
  /** What a generated row can be: `first`, or an element of the array `rows`. */
  rows(first: Missing, rows: Expr): Checked {
    let value = UNSURE;
    const diagnostics = this.host(rows.span, at => { value = this.cx.values.join(first, elementOf(this.cx.value(rows, at))); });
    return { value, diagnostics };
  }
  /** Why field `name` of a record, written as `expr`, can't be written to an input; undefined when it is present. */
  field(record: Missing, name: string, expr: Expr | undefined, need: string): string | undefined {
    const v = fieldOf(record, name);
    if (v === PRESENT) return undefined;
    // Looking for the cause takes steps of its own, as for any host expression; without them, say only what is refused.
    let message = `the field "${clip(name)}" can be missing, and ${need}`;
    this.host(NOWHERE, at => { message = this.cx.needs.explain(expr, v, at, need); });
    return message;
  }

  /** Analyses a part of the document. The first one that needs too many steps is the last. */
  private document(span: Span, run: (at: Place) => void): Diagnostic[] {
    if (this.gaveUp) return [];
    const found = attempt(run);
    if (found) return found;
    this.gaveUp = true;
    this.kept.clear();
    return [{ severity: 'error', span, message: `calc can't tell where a number can be missing: the check needs more than ${DOCUMENT_STEPS} steps; use fewer nested loops, and fewer function arguments that can be missing` }];
  }
  /** Analyses what a host asks for, with steps of its own, and keeps nothing of it. */
  private host(span: Span, run: (at: Place) => void): Diagnostic[] {
    return this.steps.apart(EXPRESSION_STEPS, () => this.kept.apart(() => attempt(run)))
      ?? [{ severity: 'error', span, message: `calc can't tell whether a number here can be missing: the check needs more than ${EXPRESSION_STEPS} steps` }];
  }
}

/** Runs an analysis in document scope. Gives the problems it finds, or undefined when it ran out of steps. */
function attempt(run: (at: Place) => void): Diagnostic[] | undefined {
  const problems = new Problems();
  try {
    run({ problems });
    return problems.diagnostics();
  } catch (e) {
    if (!ranOut(e)) throw e;
    return undefined;
  }
}
