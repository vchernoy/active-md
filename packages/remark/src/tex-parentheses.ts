const OPERATOR = /(?:\\(?:cdot|times|div)|[+\-*/])$/;

/**
 * Whether a number needs parentheses in the place of a placeholder, in math. `number` is `value` as TeX. Only a compound
 * number can: a negative, a formatted or a scientific one.
 */
export function needsParentheses(tex: string, { start, end }: { start: number; end: number }, value: number, number: string): boolean {
  const compound = value < 0 || !/^\d+(?:\.\d+)?$/.test(number);
  if (!compound) return false;
  if (/^\s*\^/.test(tex.slice(end))) return true;
  // A positive number whose only non-digits are grouping/decimal separators reads unambiguously
  // after a binary operator (1000 + 2,000); it still needs parentheses before ^ (2,000² is unclear).
  const grouped = value >= 0 && /^\d+(?:(?:\{,\}|\\,|\.)\d+)+$/.test(number);
  return !grouped && followsBinaryOperator(tex, start);
}

/** Whether a binary operator is right before `at`. A sign after another operator/opening delimiter is unary, not binary. */
function followsBinaryOperator(tex: string, at: number): boolean {
  const end = trimmedEnd(tex, at);
  const operator = OPERATOR.exec(endingAt(tex, end))?.[0];
  if (!operator) return false;
  const left = endingAt(tex, trimmedEnd(tex, end - operator.length));
  return !!left && !OPERATOR.test(left) && !/[=^_([{,:]$/.test(left);
}

/** Where the text before `end` ends, without the white space there. */
function trimmedEnd(tex: string, end: number): number {
  while (end > 0 && /\s/.test(tex[end - 1]!)) end--;
  return end;
}

/** The last characters before `end`, enough for the longest operator. Avoids rescanning a long formula per placeholder. */
const endingAt = (tex: string, end: number): string => tex.slice(Math.max(0, end - '\\times'.length), end);
