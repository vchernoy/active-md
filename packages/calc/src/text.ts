import { formatNumber, parseFormat } from './format.js';
import type { Expr, Span } from './types.js';

/**
 * Text built from numbers (#551): `text(value, format)` and `join(a, b, …)`. The checks both type passes share, and
 * what a call costs.
 */
type Call = Extract<Expr, { kind: 'call' }>;

/**
 * The locale `text` prints with when the host gives none. A fixed one, unlike `formatNumber`'s: a string can be compared
 * and chosen by, so the same program must give the same values wherever it runs.
 */
export const DEFAULT_LOCALE = 'en-US';

/**
 * Steps one `text` takes besides one per character it gives. Formatting takes 2 to 8 microseconds (Node 22), as long
 * as 40 to 150 ordinary steps.
 */
export const TEXT_STEPS = 50;
/** The most UTF-16 units one number can take: 1e308 has 309 digits (two units each in some scripts), 102 separators and 15 decimals. */
const MAX_NUMBER_TEXT = 1000;

/** The most steps a `text` or `join` call takes beyond its own and its arguments', as the evaluator charges them. */
export function textCost(e: Call, maxString: number): number {
  if (e.fn === 'text') return TEXT_STEPS + MAX_NUMBER_TEXT;
  return Math.min(maxString, e.args.reduce((n, a) => n + (a.kind === 'str' ? a.value.length : a.kind === 'call' && !a.target && a.fn === 'text' ? MAX_NUMBER_TEXT : maxString), 0));
}

/** What is wrong with the format of `text(value, format)`, or undefined. */
export function formatProblem(e: Call): { span: Span; message: string } | undefined {
  const format = e.args[1]!;
  if (format.kind !== 'str' || !format.value) return { span: format.span, message: 'the format of text must be written as a string, such as "plain" or "fixed:2"' };
  const spec = format.value;
  // Quote only a short format that can't disturb the line it is shown on.
  const parsed = parseFormat(/^[^\p{C}\p{Zl}\p{Zp}]{1,40}$/u.test(spec) ? spec : '…');
  return typeof parsed === 'string' ? { span: format.span, message: parsed } : undefined;
}

/** The text of `value` for a checked `text` call. */
export function numberText(value: number, e: Call): string | undefined {
  const spec = e.args[1];
  const format = spec?.kind === 'str' ? parseFormat(spec.value) : '';
  return typeof format === 'string' ? undefined : formatNumber(value, format, e.locale ?? DEFAULT_LOCALE);
}

/** Why `what`, given to `join` as `arg`, isn't a string. `name`: the argument as written, when it has one. */
export function joinProblem(what: string, number: boolean, name?: string): string {
  return number ? `join takes strings, and ${name ? `"${name}"` : 'this'} is a number; use text(${name ?? '…'}, "plain")` : `join takes strings; this is ${what}`;
}

/** The message for `+` with a string beside it. */
export const PLUS_STRING = 'a number is needed here; this is a string (to join text, write join("a", "b"); for a number, text(x, "plain"))';
