/** Operators and brackets, and what to say of a character that Calc doesn't have. */

// A longer one comes before its own start.
const OPS = ['??', '==', '!=', '<=', '>=', '<', '>', '..', '(', ')', '{', '}', '[', ']', ':', ',', '=', '+', '-', '*', '/', '%', '^', '×', '÷'];

/** Characters that look like an operator or a quote, and what to write instead. */
const LOOKALIKES: Record<string, string> = {
  '≤': '"<="', '≥': '">="', '≠': '"!="', '−': '"-" (a plain hyphen-minus)', '–': '"-" (a plain hyphen-minus)',
  '“': 'straight double quotes "…"', '”': 'straight double quotes "…"', '‘': 'straight double quotes "…"', '’': 'straight double quotes "…"',
};

/** The operator or bracket that starts at `start`, if one does, and where it ends. `×` and `÷` give `*` and `/`. */
export function readOperator(text: string, start: number): { end: number; value: string } | undefined {
  const op = OPS.find(o => text.startsWith(o, start));
  if (op === undefined) return undefined;
  return { end: start + op.length, value: op === '×' ? '*' : op === '÷' ? '/' : op };
}

/**
 * The problem with the character at `start`, which nothing in Calc starts with. It is one whole character, an emoji or
 * other astral character included, with a hint for the typographic forms of operators and quotes that documents often
 * contain (#635).
 */
export function unexpectedCharacter(text: string, start: number): { end: number; problem: string } {
  const ch = String.fromCodePoint(text.codePointAt(start)!);
  const hint = LOOKALIKES[ch];
  return { end: start + ch.length, problem: `unexpected character "${ch}"${hint ? `; use ${hint}` : ''}` };
}
