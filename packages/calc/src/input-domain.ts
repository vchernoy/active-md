/** Checks the values that an input can take: those of its domain (#566, #578), and those of the lists in its constraint. */
import type { ConstantList } from './input-constants.js';
import { checkedValue, inputKey } from './record-input.js';
import { MAX_DOMAIN_VALUES, type Diagnostic, type Expr, type InputRecord, type Shape, type Span } from './types.js';

export type Domain = { numbers: readonly number[]; choices?: undefined } | { numbers?: undefined; choices: readonly string[] | readonly InputRecord[] };

/**
 * The values of a list written at `expr`, in written order, or undefined with a problem. `record`: the input `name` is a
 * record of this shape, which each choice must have.
 */
export function checkDomain(listed: ConstantList, expr: Expr, problems: Diagnostic[], warnings: Diagnostic[], record?: { name: string; shape: Shape }): Domain | undefined {
  return 'numbers' in listed ? checkNumbers(listed.numbers, expr, problems) : checkChoices(listed.choices, expr, problems, warnings, record);
}

/** Where value `i` is written, when the list is a literal. */
const spanOf = (expr: Expr, i: number): Span => (expr.kind === 'array' ? expr.items[i]?.span : undefined) ?? expr.span;

function checkNumbers(items: readonly number[], expr: Expr, problems: Diagnostic[]): Domain | undefined {
  const fail = (message: string, span = expr.span): undefined => { problems.push({ severity: 'error', span, message }); };
  if (!items.length) return fail('a domain needs at least one value');
  if (items.length > MAX_DOMAIN_VALUES) return fail(`a domain can list at most ${MAX_DOMAIN_VALUES} values; this one has ${items.length}`);
  const seen = new Set<number>();
  for (let i = 0; i < items.length; i++) {
    const v = items[i] === 0 ? 0 : items[i]!;
    if (seen.has(v)) return fail(`the domain lists ${v} more than once; each value is listed once`, spanOf(expr, i));
    seen.add(v);
  }
  return { numbers: Object.freeze([...seen]) };
}

/** Strings, or records without a missing number: the analysis has refused one (#547). */
function checkChoices(items: readonly string[] | readonly InputRecord[], expr: Expr, problems: Diagnostic[], warnings: Diagnostic[], record?: { name: string; shape: Shape }): Domain | undefined {
  const fail = (message: string, span = expr.span): undefined => { problems.push({ severity: 'error', span, message }); };
  if (!items.length || items.length > MAX_DOMAIN_VALUES) return fail(`a domain needs 1..${MAX_DOMAIN_VALUES} values`);
  const listed = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    const checked = record && checkedValue(record.name, record.shape, items[i]);
    if (typeof checked === 'string') return fail(`domain choice ${i + 1}: ${checked}`);
    const key = inputKey(items[i]!);
    if (listed.has(key)) return fail(`duplicate domain value at position ${i + 1}`, spanOf(expr, i));
    listed.add(key);
  }
  const twin = sameSpelling(items);
  if (twin) warnings.push({ severity: 'warning', span: spanOf(expr, twin[1]),
    message: `domain values ${twin[0] + 1} and ${twin[1] + 1} are the same text after Unicode normalization (NFC) but are stored differently, so a reader can't tell them apart; keep one spelling` });
  return { choices: items };
}

/** The first two strings that differ only in Unicode normalization: they stay distinct values, but look the same (#603). */
function sameSpelling(items: readonly (string | InputRecord)[]): [number, number] | undefined {
  const spelled = new Map<string, number>();
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    if (typeof item !== 'string') return undefined;
    const key = item.normalize('NFC'), first = spelled.get(key);
    if (first !== undefined) return [first, i];
    spelled.set(key, i);
  }
  return undefined;
}
