import { braceIndex, type BraceIndex } from './brace-index.js';

/**
 * Brace-free `{{expr}}` only.
 * @deprecated Math and labels use {@link scanPlaceholders}, which also accepts Calc blocks (#217).
 */
export const PLACEHOLDER = /\{\{([^{}]*?)\}\}/g;

/** One `{{…}}`: `start` is at its first brace, `end` just after its last; `source` is the text between. */
export type PlaceholderMatch = { start: number; end: number; source: string };
export type PlaceholderScan = {
  /**
   * Literal text and placeholders, in order. With `escapes`, the literal text has its Markdown backslash
   * escapes resolved: a `\{{` is already a literal `{{` here, and a `\$` a `$`.
   */
  parts: (string | PlaceholderMatch)[];
  matches: PlaceholderMatch[];
  /** Offset of a `{{` that never closes. */
  unclosed?: number;
  /** Labels only: offset of a `{{` whose inner braces are not a Calc block. */
  malformed?: number;
};

/**
 * Find `{{…}}` placeholders, the same way for math and labels (#217, D1 option A).
 * - In a run of opening braces the placeholder opens at the last two; braces before them are text,
 *   so `x^{{{n}}+1}` is `x^{` + `{{n}}` + `+1}`. A block right after `{{` therefore needs a space.
 * - Inside, `{` and `}` nest; the placeholder ends at the first `}}` at depth zero.
 *   Braces and semicolons in Calc strings are text (#873).
 * - Inner braces count only for a Calc block or record, recognised by its shape: the first
 *   non-space character after `{{` is `{`, the text has a `;`, or a `{` inside opens a record
 *   literal (`{ name:`, #298), as in `{{ 2 * ({ a: 10 }.a) }}`. Otherwise the braces are TeX
 *   grouping, as before blocks, so `\sqrt{{a^{2}}}` and `\frac{{x_{1}}}{2}` stay TeX (labels: malformed).
 * - In math, a `}` at depth zero that doesn't start `}}` means the braces are TeX grouping, not a
 *   placeholder (`{{x}^2}}`), as before. In labels it leaves the placeholder unclosed.
 *   Quotes in separate TeX groups are no Calc string, and don't hide the braces between them (`texGroups`).
 * - `escapes` (labels): `\{{` is a literal `{{`, and the literal text reads Markdown's backslash escapes as a
 *   label without placeholders does (#605): `\$` is `$` and `\\` is one backslash, so `\\{{x}}` is a backslash
 *   and a placeholder. The source of a placeholder is never unescaped.
 *
 * Linear time: a `{{` that is no placeholder never makes it read the text after it again.
 */
export function scanPlaceholders(text: string, { escapes = false }: { escapes?: boolean } = {}): PlaceholderScan {
  const braces = braceIndex(text, { strings: true });
  const groups = texGroups(text);
  const parts = partsInOrder(text, escapes);
  let from = 0;
  for (let run = text.indexOf('{{'); run >= 0; run = text.indexOf('{{', from)) {
    if (escapes && isEscaped(text, run)) {
      parts.escapedBraces(run);
      from = run + 2;
      continue;
    }
    const open = lastPair(text, run);
    // The `}` matching the second brace is the first `}` at depth zero inside the placeholder.
    const close = braces.closing(open + 1);
    if (!escapes && (close < 0 || braces.neverNumber(open + 2)) && groups(open)) {
      from = open + 1;
      continue;
    }
    const closed = close >= 0 && text[close + 1] === '}';
    if (closed && braces.calcShaped(open + 2)) {
      from = close + 2;
      parts.placeholder(open, from);
      continue;
    }
    // In math these braces are TeX grouping, unless they never close. A label has no grouping.
    if (close < 0 || escapes) return closed ? { ...parts.finish(), malformed: open } : { ...parts.finish(), unclosed: open };
    from = open + 1;
  }
  return parts.finish();
}

/**
 * For a formula: whether the two braces at an offset are TeX grouping if its quotes don't make Calc strings, as in
 * `\sqrt{{\text{"}}} + \text{"}`. Without quotes the scan needs no second look.
 */
function texGroups(text: string): (open: number) => boolean {
  if (!text.includes('"')) return () => false;
  let braces: BraceIndex | undefined;
  return open => {
    braces ??= braceIndex(text);
    const close = braces.closing(open + 1);
    return close >= 0 && braces.closing(open) >= 0 && (text[close + 1] !== '}' || !braces.calcShaped(open + 2));
  };
}

/** Collects the parts of a text from left to right: what is between two placeholders is literal text. */
function partsInOrder(text: string, escapes: boolean) {
  const parts: (string | PlaceholderMatch)[] = [];
  const matches: PlaceholderMatch[] = [];
  let cursor = 0;
  const literal = (end: number, extra = ''): void => {
    const t = (escapes ? unescapeMarkdown(text.slice(cursor, end)) : text.slice(cursor, end)) + extra;
    if (!t) return;
    if (typeof parts[parts.length - 1] === 'string') parts[parts.length - 1] += t;
    else parts.push(t);
  };
  return {
    /** A `\{{`, whose braces are at `start`. */
    escapedBraces(start: number): void {
      literal(start - 1, '{{');
      cursor = start + 2;
    },
    placeholder(start: number, end: number): void {
      const match = { start, end, source: text.slice(start + 2, end - 2) };
      literal(start);
      parts.push(match);
      matches.push(match);
      cursor = end;
    },
    /** All parts: the text that is left is literal. */
    finish(): PlaceholderScan {
      literal(text.length);
      return { parts, matches };
    },
  };
}

/** Whether an odd run of backslashes ends at `at`; an even run is escaped backslashes. */
function isEscaped(text: string, at: number): boolean {
  let start = at;
  while (text[start - 1] === '\\') start--;
  return (at - start) % 2 === 1;
}

/** The last two braces of the run of opening braces that starts at `run`. */
function lastPair(text: string, run: number): number {
  let open = run;
  while (text[open + 2] === '{') open++;
  return open;
}

/** Markdown's backslash escapes: a backslash before ASCII punctuation is that character (CommonMark 2.4). */
function unescapeMarkdown(text: string): string {
  return text.includes('\\') ? text.replace(/\\([!-/:-@[-`{-~])/g, '$1') : text;
}

/**
 * A hint for a block written with no space after `{{`: `{{{ y = 2; y }}}` opens at the last two
 * braces, so Calc gets `y = 2; y`. Empty unless the placeholder sits right after a `{` and has a `;`.
 */
export function blockSpaceHint(text: string, match: PlaceholderMatch): string {
  return text[match.start - 1] === '{' && match.source.includes(';') ? ' (for a block right inside {{…}}, put a space after {{: {{ { … } }})' : '';
}
