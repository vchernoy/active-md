/** A `:::when` line that Markdown left as text. `literal`: its condition has a quote, so it compares a text. */
export type FailedWhen = { at: number; literal: boolean };

/** The marks of quotes and indentation, then the opener with the start of its label or attributes. */
const OPENER = /^[ \t>]*(:{3,}when[[{])/;

/**
 * The `:::when[` and `:::when{` lines in the paragraph text from `from`, where a line starts, to `to`. Such a line is an
 * opener that failed to parse, so the content it should guard is always shown (#595). An unbalanced `[` or `]` in a
 * quoted literal is the usual cause: it ends the directive label early, or never ends it.
 * Yield each candidate as it is read, so a caller can stop scanning when its hint budget is exhausted.
 */
export function* findFailedWhens(source: string, from: number, to: number): Generator<FailedWhen> {
  const text = source.slice(from, to);
  if (!text.includes(':::when')) return;
  let start = 0;
  while (start < text.length) {
    const opener = OPENER.exec(text.slice(start, start + 64));
    if (opener) {
      const at = from + start + opener[0].length - opener[1]!.length;
      // The whole line, which can go on after the text: `*`, `:name` or a link in the condition starts another node.
      const eol = source.indexOf('\n', at);
      const line = source.slice(at, eol < 0 ? source.length : eol);
      yield { at, literal: opener[1]!.endsWith('[') && condition(line, opener[1]!.length).includes('"') };
    }
    start = text.indexOf('\n', start) + 1 || text.length;
  }
}

/**
 * The condition that starts at `from`, as Markdown reads a label: to the `]` that closes it. An open `[` can hide that
 * one, so the condition also ends before `]{`. Without an end it is the rest of the line.
 */
function condition(line: string, from: number): string {
  let open = 0;
  for (let i = from; i < line.length; i++) {
    const char = line[i]!;
    if (char === '\\' && /[[\]\\]/.test(line[i + 1] ?? '')) i++;
    else if (char === '[') open++;
    else if (char === ']' && (open-- === 0 || line[i + 1] === '{')) return line.slice(from, i);
  }
  return line.slice(from);
}

/**
 * What to tell the author about a failed `:::when`. A quote in the condition points at a string literal. Otherwise an
 * attribute hint on the same line already says what to fix, and there is nothing to add.
 */
export function failedWhenHint({ literal }: FailedWhen, lineHasHint: boolean): string | undefined {
  if (literal) return 'Malformed when condition. Move the string comparison to a named Calc value and use :::when[name].';
  if (lineHasHint) return undefined;
  return 'Malformed when opener, so its content is always shown. Check the brackets of the condition and the attributes after it.';
}
