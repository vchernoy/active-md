/** Numbers as Calc writes them: `12`, `.5`, `1_000`, `2.5e-3`. A sign in front is an operator. */

const DIGIT = /[0-9]/;
const DIGIT_OR_GAP = /[0-9_]/;

/** Whether a number starts at `i`. */
export const startsNumber = (text: string, i: number): boolean =>
  DIGIT.test(text[i] ?? '') || (text[i] === '.' && DIGIT.test(text[i + 1] ?? ''));

/** The number that starts at `start`: where it ends, and its value or what is wrong with it. */
export function readNumber(text: string, start: number): { end: number; value: number } | { end: number; problem: string } {
  const end = numberEnd(text, start), raw = text.slice(start, end);
  if (/_$|__|_\.|\._/.test(raw)) return { end, problem: `badly placed "_" in number ${raw}` };
  const value = Number(raw.replace(/_/g, ''));
  return Number.isFinite(value) ? { end, value } : { end, problem: `invalid number ${raw}` };
}

function numberEnd(text: string, start: number): number {
  let i = skip(text, start, DIGIT_OR_GAP);
  // The first `.` of `1..5` belongs to the range.
  if (text[i] === '.' && text[i + 1] !== '.') i = skip(text, i + 1, DIGIT_OR_GAP);
  // Without a digit or a sign after it, an `e` starts a name.
  if ((text[i] === 'e' || text[i] === 'E') && /[0-9+-]/.test(text[i + 1] ?? '')) {
    i++;
    if (text[i] === '+' || text[i] === '-') i++;
    i = skip(text, i, DIGIT);
  }
  return i;
}

function skip(text: string, start: number, characters: RegExp): number {
  let i = start;
  while (i < text.length && characters.test(text[i]!)) i++;
  return i;
}
