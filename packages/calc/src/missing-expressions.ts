import { UNREAD } from './internal-names.js';
import { narrow } from './missing-conditions.js';
import { clip, nameOf } from './missing-messages.js';
import type { Rule } from './missing-rule.js';
import { inside } from './missing-scope.js';
import { ARITHMETIC, fieldOf, PRESENT, UNSURE, type Missing } from './missing-values.js';
import type { ExprOf, LocalDefinition } from './types.js';

/** What can be missing in an operator, an `if`, a block and a record. */

export const analyseNot: Rule<'not'> = (e, at, { value, needs }) => {
  needs.check(e.arg, value(e.arg, at), at, '"not" needs a number');
  return PRESENT;
};

export const analyseCoalesce: Rule<'coalesce'> = (e, at, { value }) => {
  const left = value(e.left, at), right = value(e.right, at);
  return left === PRESENT ? PRESENT : right;
};

export const analyseBinary: Rule<'bin'> = (e, at, cx) => {
  const { value, needs, values } = cx;
  if (e.op === 'and' || e.op === 'or') {
    const need = `"${e.op}" needs a number`;
    needs.check(e.left, value(e.left, at), at, need);
    // The right side runs only when the left one is true (and) or false (or).
    const then = narrow(e.left, e.op === 'and', at, cx);
    needs.check(e.right, value(e.right, then), then, need);
    return PRESENT;
  }
  const left = value(e.left, at), right = value(e.right, at);
  if (ARITHMETIC.has(e.op)) return values.join(left, right);
  if (e.op !== 'in' && (e.left.kind === 'none' || e.right.kind === 'none')) {
    at.problems.report(e.span, comparedWithNone(e));
    return PRESENT;
  }
  const need = `"${e.op}" can't compare a missing number`;
  needs.check(e.left, left, at, need);
  needs.check(e.right, right, at, need);
  return PRESENT;
};
function comparedWithNone(e: ExprOf<'bin'>): string {
  const name = clip(nameOf(e.left.kind === 'none' ? e.right : e.left) ?? '…'), test = `isNone(${name})`;
  return `none can't be compared; use ${e.op === '!=' ? `not ${test}` : test} to test whether ${name === '…' ? 'a number' : name} is missing`;
}

export const analyseIf: Rule<'if'> = (e, at, cx) => {
  const { value, needs, values } = cx;
  // No condition is decided here, not even a constant one: what can be missing is a property of the source.
  let result = PRESENT;
  for (let i = 0; i < e.args.length - 1; i += 2) {
    const condition = e.args[i]!;
    needs.check(condition, value(condition, at), at, 'a condition needs a number');
    result = values.join(result, value(e.args[i + 1]!, narrow(condition, true, at, cx)));
    at = narrow(condition, false, at, cx);
  }
  return values.join(result, value(e.args[e.args.length - 1]!, at));
};

export const analyseBlock: Rule<'block'> = (e, at, { value }) => {
  const names = new Map<string, Missing>(), block = inside(at, names);
  for (const d of e.defs) names.set(d.name, isUnread(d) ? PRESENT : value(d.expr, block));
  const result = value(e.result, block);
  // A `with` on a value of unknown type, because of an error (`unknownDerive`), is unknown too. Its block ends in that value
  // only to reach the error, and a loop whose state holds its own earlier value like this would nest deeper each round.
  return e.defs[0]?.name === `${UNREAD}derive` ? PRESENT : result;
};
/**
 * A part of a record literal that nothing reads is kept only to check its names (#298). It is never
 * evaluated, and may have lost the condition it was written under, so it makes no decision here.
 */
const isUnread = (d: LocalDefinition): boolean => d.scopeOnly || (d.name.startsWith(UNREAD) && !d.name.startsWith(`${UNREAD}pattern`));

export const analyseRecord: Rule<'record'> = (e, at, { value, values }) => values.recordOf(new Map(e.fields.map(f => [f.name, value(f.expr, at)])));

export const analyseField: Rule<'field'> = (e, at, { value }) => fieldOf(value(e.of, at), e.name);

export const analyseWith: Rule<'with'> = (e, at, { value, values }) => {
  const base = value(e.base, at), rec = value(e.rec, at);
  if (base === UNSURE || rec === UNSURE) return UNSURE;
  const fields = new Map(base.k === 'rec' ? base.fields : []);
  // Each field of the right side replaces the base's, so a present one ends what was missing there.
  for (const name of e.rec.kind === 'record' ? e.rec.fields.map(f => f.name) : e.names ?? []) fields.delete(name);
  if (rec.k === 'rec') for (const [name, v] of rec.fields) fields.set(name, v);
  return values.recordOf(fields);
};
