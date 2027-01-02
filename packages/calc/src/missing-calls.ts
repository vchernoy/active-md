import { arrayFunction, builtin } from './builtins.js';
import { authored, callName } from './internal-names.js';
import { clip, nameOf } from './missing-messages.js';
import type { Analysis, Rule } from './missing-rule.js';
import type { Place } from './missing-scope.js';
import { PRESENT, UNSURE, type Missing } from './missing-values.js';
import type { ExprOf, UserFunction } from './types.js';

/** What calls return: a document function, for its arguments, and the built-ins. */
export const analyseCall: Rule<'call'> = (e, at, cx) => {
  const args = e.args.map(a => cx.value(a, at));
  if (e.target) return ofFunction(e, e.target, args, at, cx);
  // A function with an error has its message already, and nobody knows what it would return.
  return builtin(e.fn) || arrayFunction(e.fn) ? ofBuiltin(e, args, at, cx) : PRESENT;
};

function ofFunction(e: ExprOf<'call'>, fn: UserFunction, args: readonly Missing[], at: Place, { needs, functions }: Analysis): Missing {
  let refused = false;
  for (let i = 0; i < Math.min(fn.moduleInputs ?? 0, args.length); i++) {
    // A module's input (#611) is an input: what a call gives it must be there.
    needs.check(e.args[i]!, args[i]!, at, `the input "${clip(authored(fn.binders[i]!) ?? '')}" of ${clip(callName(e))} needs a value`);
    refused ||= args[i] !== PRESENT;
  }
  const { value, problem } = functions.call(fn, args);
  // The result can still be missing; what the refused argument does in the module isn't reported again.
  if (problem && !refused) at.problems.report(e.span, problem.text, [callName(e), ...problem.through]);
  return value;
}

function ofBuiltin(e: ExprOf<'call'>, args: readonly Missing[], at: Place, { needs, values }: Analysis): Missing {
  switch (e.fn) {
    // Text is never missing (#551), so `text` needs its number; `join` takes strings, which are always there.
    case 'isNone': case 'len': case 'join': return PRESENT;
    case 'text': needs.check(e.args[0]!, args[0]!, at, 'text needs a number'); return PRESENT;
    case 'range': e.args.forEach((a, i) => needs.check(a, args[i]!, at, 'range needs numbers')); return PRESENT;
  }
  if (args.length === 1 && (e.fn === 'sum' || e.fn === 'mean' || e.fn === 'all' || e.fn === 'any' || args[0]!.k === 'arr')) {
    reduce(e, args[0]!, at, needs);
    return PRESENT;
  }
  // Any other built-in is missing when an argument is.
  return args.reduce((a, b) => values.join(a, b), PRESENT);
}

/** A reduction of an array, such as `sum(xs)`, needs every element. */
function reduce(e: ExprOf<'call'>, xs: Missing, at: Place, needs: Analysis['needs']): void {
  const array = e.args[0]!;
  if (xs === PRESENT) return;
  if (xs === UNSURE) return needs.check(array, xs, at, `${e.fn} needs numbers`);
  const written = nameOf(array), name = written && clip(written);
  at.problems.report(array.span, `an element of ${name ? `"${name}"` : 'this array'} can be missing, and ${e.fn} needs numbers; leave the missing ones out first, such as ${e.fn}(for x in ${name ?? '…'} if not isNone(x) then x)`);
}
