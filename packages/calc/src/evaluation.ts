import { arithmetic, binary, negated } from './arithmetic.js';
import type { Budget } from './budget.js';
import { evalArray, evalFor, evalIndex } from './evaluate-arrays.js';
import { builtinRule } from './evaluate-builtins.js';
import { evalCall } from './evaluate-calls.js';
import { evalArrayRef } from './evaluate-document-array.js';
import { evalLoop } from './evaluate-loop.js';
import { blockFrame, evalRef } from './evaluate-names.js';
import { compare, evalCoalesce, evalIf } from './evaluate-operators.js';
import { evalField, evalRecord, evalWith } from './evaluate-records.js';
import type { Frame } from './frames.js';
import type { Expr, HostArray, NameResult } from './types.js';
import { maybe, NONE, num, SKIPPED, type Value } from './values.js';

/** @internal The current value of an array input (#86), as evaluation reads it; never returned to hosts. */
export type ArrayRead = { readonly kind: 'array'; readonly items: HostArray };
/**
 * A name's current result; `session.get` fits, so a record-valued name may come back as a record (#333).
 * An array input's value comes back as an `ArrayRead` (#86).
 */
export type Lookup = (name: string) => NameResult | ArrayRead | undefined;

/** Evaluates expressions against the results that `lookup` gives, within `budget`. Each kind of expression has a rule, which gets this to evaluate what is inside it. */
export class Evaluation {
  constructor(readonly lookup: Lookup, readonly budget: Budget) {}
  /** The same evaluation within another budget. */
  within(budget: Budget): Evaluation { return new Evaluation(this.lookup, budget); }

  /**
   * One level of evaluation: nesting is counted here. A level costs this frame and at most the frame
   * of one rule, and each of those holds only what its kind of node needs. One function
   * with every kind's locals had a frame three times larger: long chains overflowed the JS stack just
   * before the nesting limit, where the frames are not optimized yet. Keep this one free of locals.
   * `frame`: the names that `expr` sees besides the document's.
   */
  evaluate(expr: Expr, frame?: Frame): Value {
    this.budget.enter();
    try {
      // A folded constant costs its expression what the source could have taken, and the page only this step.
      this.budget.step(expr.steps ?? 1, expr.steps === 0 ? 0 : 1);
      switch (expr.kind) {
        case 'str':
        case 'num': return expr.value;
        case 'ref': return evalRef(expr, this, frame);
        case 'none': return NONE;
        case 'coalesce': return evalCoalesce(expr, this, frame);
        case 'neg': return negated(maybe(this.evaluate(expr.arg, frame), expr.arg));
        case 'not': return Number(num(this.evaluate(expr.arg, frame), expr.arg) === 0);
        case 'if': return evalIf(expr, this, frame);
        case 'bin':
          switch (expr.op) {
            case '==': case '!=': case 'in': return compare(expr, this, frame);
            case 'and': return num(this.evaluate(expr.left, frame), expr.left) === 0 ? 0 : Number(num(this.evaluate(expr.right, frame), expr.right) !== 0);
            case 'or': return num(this.evaluate(expr.left, frame), expr.left) !== 0 ? 1 : Number(num(this.evaluate(expr.right, frame), expr.right) !== 0);
            case '<': case '<=': case '>': case '>=':
              return binary(expr, num(this.evaluate(expr.left, frame), expr.left), num(this.evaluate(expr.right, frame), expr.right));
            default: return arithmetic(expr, maybe(this.evaluate(expr.left, frame), expr.left), maybe(this.evaluate(expr.right, frame), expr.right));
          }
        case 'call':
          if (!expr.target) return builtinRule(expr)(expr, this, frame);
          // At document level a call reads only document names, fixed for the pass: reuse its value.
          return frame ? evalCall(expr, expr.target, this, frame)
            : this.budget.pass.calls.get(expr) ?? this.budget.pass.call(expr, evalCall(expr, expr.target, this, frame));
        // A duplicate local is a parse error; keep the first, as parse() reports the second.
        case 'block': return this.evaluate(expr.result, blockFrame(expr, frame));
        case 'record': return evalRecord(expr, frame);
        case 'skip': return SKIPPED;
        case 'index': return evalIndex(expr, this, frame);
        case 'arrayRef': return evalArrayRef(expr, this);
        case 'array': return evalArray(expr, this, frame);
        case 'for': return evalFor(expr, this, frame);
        case 'loop': return evalLoop(expr, this, frame);
        case 'with': return evalWith(expr, this, frame);
        case 'field': return evalField(expr, this, frame);
      }
    } finally { this.budget.leave(); }
  }
}
