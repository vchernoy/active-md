import { formatNumber, type Format } from '@vchernoy/calc';
import type { KatexOptions as KatexSettings } from 'katex';
import { MISSING_TEXT, type NumberResult } from './chart.js';
import { numericBinding } from './numeric-binding.js';

export { numericBinding as mathBinding, type NumericBinding as MathBinding } from './numeric-binding.js';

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

const BRACE = 1, BLOCK = 2, NOT_CALC = 4, TOP_SEP = 8, STRING = 16, STRING_CONTEXT = 32;

/**
 * Index the first depth-zero closing brace and the intervening shape from every offset.
 * Work backwards: jump over nested groups and (for Calc) closed strings, never rescan
 * a failed TeX candidate (#873). A raw index is needed only for an ambiguous math group.
 */
function placeholderIndex(text: string, calcStrings: boolean) {
  const closeAt = new Int32Array(text.length + 1).fill(-1);
  const shape = new Uint8Array(text.length + 1);
  const quoteAt = calcStrings ? new Int32Array(text.length + 2).fill(-1) : undefined;
  // `{ name :` opens a record literal (#298). Exclude Cyrillic non-letters U+0482–U+0489 to match lexer.ts (#742, #748).
  const recordOpen = /\{\s*[A-Za-z_\u0400-\u0481\u048A-\u04FF][A-Za-z0-9_\u0400-\u0481\u048A-\u04FF]*\s*:/y;
  for (let i = text.length - 1; i >= 0; i--) {
    const ch = text[i]!;
    // First unescaped quote before the next newline, as read from within a Calc string.
    if (quoteAt) quoteAt[i] = ch === '"' ? i : ch === '\n' ? -1
      : ch === '\\' ? (text[i + 1] === '\n' ? -1 : quoteAt[i + 2]!) : quoteAt[i + 1]!;
    if (ch === '}') { closeAt[i] = i; continue; }
    let next = i + 1, flags = ch === ';' ? BLOCK | TOP_SEP : ch === '\\' ? NOT_CALC : 0;
    // A math binding must produce a number. A Calc string has no numeric use by itself
    // or through arithmetic; it needs comparison/membership, a call, a collection, or
    // a binding that can store or ignore it. Conservatively count these syntax forms as
    // possible context; this is only used to select an already balanced raw TeX group.
    if (quoteAt && ('=([:'.includes(ch) || (ch === 'i' && text[i + 1] === 'n'))) flags |= STRING_CONTEXT;
    if (ch === '{') {
      const inner = closeAt[next]!;
      if (inner < 0) continue;
      recordOpen.lastIndex = i;
      flags |= BRACE | (shape[next]! & ~TOP_SEP) | (recordOpen.test(text) ? BLOCK : 0);
      next = inner + 1;
    } else if (ch === '"' && quoteAt && quoteAt[next]! >= 0) {
      flags |= STRING;
      next = quoteAt[next]! + 1;
    }
    // An unterminated string has no end to jump over. Keep its braces available so Calc
    // can diagnose an invalid string in an otherwise closed placeholder.
    closeAt[i] = closeAt[next]!;
    shape[i] = flags | shape[next]!;
  }
  return { closeAt, shape };
}

/**
 * Find `{{…}}` placeholders, the same way for math and labels (#217, D1 option A).
 * - In a run of opening braces the placeholder opens at the last two; braces before them are text,
 *   so `x^{{{n}}+1}` is `x^{` + `{{n}}` + `+1}`. A block right after `{{` therefore needs a space.
 * - Inside, `{` and `}` nest; the placeholder ends at the first `}}` at depth zero.
 *   Braces and semicolons inside Calc strings are text, not delimiters or block-shape evidence.
 * - Inner braces count only for a Calc block or record, recognised by its shape: the first
 *   non-space character after `{{` is `{`, the text has a `;`, or a `{` inside opens a record
 *   literal (`{ name:`, #298), as in `{{ 2 * ({ a: 10 }.a) }}`. Otherwise the braces are TeX
 *   grouping, as before blocks, so `\sqrt{{a^{2}}}` and `\frac{{x_{1}}}{2}` stay TeX (labels: malformed).
 * - In math, a `}` at depth zero that doesn't start `}}` means the braces are TeX grouping, not a
 *   placeholder (`{{x}^2}}`), as before. In labels it leaves the placeholder unclosed.
 *   Literal quotes in separate balanced TeX groups do not swallow their closing braces.
 * - `escapes` (labels): `\{{` is a literal `{{`, and the literal text reads Markdown's backslash escapes as a
 *   label without placeholders does (#605): `\$` is `$` and `\\` is one backslash, so `\\{{x}}` is a backslash
 *   and a placeholder. The source of a placeholder is never unescaped.
 */
export function scanPlaceholders(text: string, { escapes = false }: { escapes?: boolean } = {}): PlaceholderScan {
  const parts: (string | PlaceholderMatch)[] = [];
  const matches: PlaceholderMatch[] = [];
  const hasQuotes = text.includes('"');
  const { closeAt, shape } = placeholderIndex(text, hasQuotes);
  let raw: ReturnType<typeof placeholderIndex> | undefined;
  const nonSpace = new Int32Array(text.length + 1).fill(text.length);
  for (let i = text.length - 1; i >= 0; i--) nonSpace[i] = /\s/.test(text[i]!) ? nonSpace[i + 1]! : i;
  const blockShaped = (from: number, flags = shape[from]!): boolean =>
    !(flags & BRACE) || text[nonSpace[from]!] === '{' || !!(flags & BLOCK);
  // A balanced pair of raw TeX groups that the original shape rules would leave as TeX.
  // Literal quotes can sit in unrelated TeX groups, so an apparent Calc string may skip
  // their closers. Recover those groups without consuming anything after the candidate.
  const rawTexGrouping = (from: number): boolean => {
    raw ??= placeholderIndex(text, false);
    const close = raw.closeAt[from]!;
    return close >= 0 && raw.closeAt[close + 1]! >= 0
      && (text[close + 1] !== '}' || !blockShaped(from, raw.shape[from]!));
  };
  let cursor = 0, from = 0;
  const literal = (end: number, extra = ''): void => {
    const t = (escapes ? unescapeMarkdown(text.slice(cursor, end)) : text.slice(cursor, end)) + extra;
    if (!t) return;
    if (typeof parts[parts.length - 1] === 'string') parts[parts.length - 1] += t;
    else parts.push(t);
  };
  for (let run = text.indexOf('{{', from); run >= 0; run = text.indexOf('{{', from)) {
    if (escapes && run > cursor && text[run - 1] === '\\') {
      // An odd run of backslashes escapes the braces; an even run is escaped backslashes before a placeholder.
      // Each backslash run sits before one `{{`, so counting it keeps the scan linear.
      let slashes = 1;
      while (run - slashes > cursor && text[run - slashes - 1] === '\\') slashes++;
      if (slashes % 2) {
        literal(run - 1, '{{');
        cursor = from = run + 2;
        continue;
      }
    }
    let open = run;
    while (text[open + 2] === '{') open++;
    // The `}` matching the second brace is the first `}` at depth zero inside the placeholder.
    const start = open + 2;
    const close = closeAt[start]!;
    // A raw TeX grouping wins if quote-aware matching lost its close, or if the candidate
    // contains evidence incompatible with a numeric Calc expression (a TeX escape,
    // a depth-zero statement separator, or a string without any possible numeric use).
    // Labels have no such fallback. Genuine Calc strings can contain braces and escapes.
    const flags = shape[start]!;
    const nonNumericString = (flags & STRING) && !(flags & STRING_CONTEXT);
    if (!escapes && hasQuotes && (close < 0 || (flags & (NOT_CALC | TOP_SEP)) || nonNumericString) && rawTexGrouping(start)) {
      from = open + 1;
      continue;
    }
    if (close < 0 || text[close + 1] !== '}') {
      // In math a stray `}` means TeX grouping; a label has no grouping, so it is an unclosed placeholder.
      if (close < 0 || escapes) { literal(text.length); return { parts, matches, unclosed: open }; }
      from = open + 1;
      continue;
    }
    if (!blockShaped(start)) {
      if (escapes) { literal(text.length); return { parts, matches, malformed: open }; }
      from = open + 1;
      continue;
    }
    const placeholder = { start: open, end: close + 2, source: text.slice(open + 2, close) };
    literal(open);
    parts.push(placeholder);
    matches.push(placeholder);
    cursor = from = placeholder.end;
  }
  literal(text.length);
  return { parts, matches };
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

/** The calc expressions used in a TeX template, without optional format specs. */
export function placeholders(tex: string): string[] {
  return scanPlaceholders(tex).matches.map(m => numericBinding(m.source).expression);
}

/**
 * Escape locale-formatted numeric text before it crosses the TeX boundary. ASCII digits, "." and signs stay math;
 * every other character that isn't a TeX special or a space is text, and a run of them is one `\\text{…}`, so a
 * compact word such as "مليون" or "हज़ार" (with its combining marks) is shaped as one word (#391).
 */
export function formattedTexNumber(value: number, format: Format, locale?: string): string {
  const text = formatNumber(value, format, locale);
  // Some locales write scientific notation as mantissa × localized-10 ^ exponent (#408).
  const power = /^(.+)×(\p{Decimal_Number}+)\^([\p{Cf}+\-−]*\p{Decimal_Number}+)$/u.exec(text);
  if (power) {
    // Built-in macros can enter text mode only when KaTeX expands them.
    const math = `${formattedTextToTex(power[1]!)}\\times ${formattedTextToTex(power[2]!)}^{${formattedTextToTex(power[3]!)}}`;
    return `\\TextOrMath{${formattedTextToTex(text)}}{${math}}`;
  }
  return formattedTextToTex(text);
}

/** Escape each numeric/text component independently, including a localized exponent. */
function formattedTextToTex(text: string): string {
  const escapes: Record<string, string> = {
    ',': '{,}', '%': '\\%', '\\': '\\backslash{}', '{': '\\{', '}': '\\}',
    '$': '\\$', '&': '\\&', '#': '\\#', '_': '\\_', '^': '\\text{\\textasciicircum}', '~': '\\text{\\textasciitilde}',
  };
  let out = '', run = '', afterText = false;
  for (const char of text) {
    const math = /^[0-9.+-]$/.test(char) ? char : /\s/u.test(char) ? '\\,' : escapes[char];
    if (math === undefined) { run += char; continue; }
    if (run) { out += `\\text{${run}}`; run = ''; afterText = true; }
    // A sign right after a text run is an exponent's ("1.2E-7"): braced, KaTeX sets it as an ordinary symbol instead of
    // a binary minus with spaces around it (#402 review).
    out += afterText && (math === '-' || math === '+') ? `{${math}}` : math;
    afterText = false;
  }
  return run ? `${out}\\text{${run}}` : out;
}

/** A number as TeX: no grouping, "." as decimal point, at most 6 decimals. */
export function texNumber(value: number): string {
  const s = Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
  if (/e/i.test(s)) {
    const [m, e] = s.split(/e/i);
    return `${m}\\times 10^{${Number(e)}}`;
  }
  return s;
}

/**
 * Substitute results into a template. Every value is one TeX group, so `x^{{n}}` and `\\sqrt{{n}}`
 * keep the whole number as the argument. Errors show as a red "?"; the message stays out of TeX. A
 * missing number (#547) is a dash set as text, valid wherever a group is, in math and in text mode.
 */
export function substitute(tex: string, results: readonly NumberResult[], locale?: string): string {
  let i = 0;
  // Track text-mode arguments in one forward pass; inserting \left into \text
  // would turn an otherwise valid numeric label into a KaTeX error.
  const textCommands = new Set(['text', 'textrm', 'textsf', 'texttt', 'textnormal', 'textbf', 'textit', 'textup', 'emph', 'textmd', 'textsc', 'mbox', 'hbox', 'operatorname']);
  // Box commands have typed arguments before their text body. Preserve their
  // remaining arguments across closing braces, including nested label groups.
  const argumentCounts = new Map([...textCommands].map(name => [name, 1]));
  for (const name of ['fbox', 'reflectbox', 'angl']) argumentCounts.set(name, 1);
  for (const name of ['colorbox', 'raisebox']) argumentCounts.set(name, 2);
  argumentCounts.set('fcolorbox', 3);
  const modes: { text: boolean; remaining: boolean[] }[] = [{ text: false, remaining: [] }];
  let pendingArguments: boolean[] = [];
  let cursor = 0, literalUntil = 0;
  const inText = (offset: number): boolean => {
    while (cursor < offset) {
      const char = tex[cursor++]!;
      if (char === '\\') {
        const command = /^[A-Za-z]+|^[\s\S]/.exec(tex.slice(cursor))?.[0] ?? '';
        cursor += command.length;
        if (command === 'verb') {
          if (tex[cursor] === '*') cursor++;
          const delimiter = tex[cursor++] ?? '';
          const end = delimiter ? tex.indexOf(delimiter, cursor) : -1;
          literalUntil = end < 0 ? tex.length : end + 1;
          cursor = literalUntil;
        }
        pendingArguments = Array<boolean>(argumentCounts.get(command) ?? 0).fill(true);
      } else if (char === '%') {
        const end = tex.indexOf('\n', cursor);
        literalUntil = end < 0 ? tex.length : end;
        cursor = literalUntil;
      } else if (char === '{') {
        const [textArgument, ...remaining] = pendingArguments;
        modes.push({ text: modes[modes.length - 1]!.text || textArgument === true, remaining });
        pendingArguments = [];
      } else if (char === '}') {
        pendingArguments = modes.length > 1 ? modes.pop()!.remaining : [];
      } else if (!/\s/.test(char)) pendingArguments.shift();
    }
    return offset < literalUntil || modes[modes.length - 1]!.text || pendingArguments[0] === true;
  };
  const replace = (match: string, source: string, offset: number): string => {
    const textMode = inText(offset);
    cursor = Math.max(cursor, offset + match.length); pendingArguments.shift();
    const r = results[i++];
    const binding = numericBinding(source);
    if (!binding.problem && r?.kind === 'none') return `{${formattedTextToTex(MISSING_TEXT)}}`;
    if (binding.problem || r?.kind !== 'value') return '{\\color{red}?}';
    const number = binding.format
      ? textMode ? formattedTextToTex(formatNumber(r.value, binding.format, locale)) : formattedTexNumber(r.value, binding.format, locale)
      : texNumber(r.value);
    const compound = r.value < 0 || !/^\d+(?:\.\d+)?$/.test(number);
    // A positive number whose only non-digits are grouping/decimal separators reads unambiguously
    // after a binary operator (1000 + 2,000); it still needs parentheses before ^ (2,000² is unclear).
    const grouped = r.value >= 0 && /^\d+(?:(?:\{,\}|\\,|\.)\d+)+$/.test(number);
    const power = /^\s*\^/.test(tex.slice(offset + match.length));
    let end = offset;
    while (end > 0 && /\s/.test(tex[end - 1]!)) end--;
    // Only bounded suffixes are needed; avoid rescanning a long template per placeholder.
    const operator = /(\\(?:cdot|times|div)|[+\-*/])$/.exec(tex.slice(Math.max(0, end - 6), end));
    let leftEnd = operator ? end - operator[0].length : 0;
    while (leftEnd > 0 && /\s/.test(tex[leftEnd - 1]!)) leftEnd--;
    const left = tex.slice(Math.max(0, leftEnd - 6), leftEnd);
    // A sign after another operator/opening delimiter is unary, not binary.
    const binary = !!operator && !!left && !/[=+\-*/^_([{,:]$/.test(left) && !/\\(?:cdot|times|div)\s*$/.test(left);
    // Unknown built-in/user macros may enter text mode only during expansion.
    // Let KaTeX choose at parse time: math gets visible parentheses, text gets
    // the unchanged number. Known text/verbatim contexts keep their old bytes.
    return `{${!textMode && compound && (power || (binary && !grouped))
      ? `\\TextOrMath{${number}}{\\left(${number}\\right)}` : number}}`;
  };
  // Placeholders are replaced left to right; `inText` reads the template forward only.
  let out = '', last = 0;
  for (const m of scanPlaceholders(tex).matches) {
    out += tex.slice(last, m.start) + replace(tex.slice(m.start, m.end), m.source, m.start);
    last = m.end;
  }
  return out + tex.slice(last);
}

/** "mathml" (default) needs no CSS or fonts; "htmlAndMathml" needs the host to load KaTeX's CSS. */
export type MathOutput = 'mathml' | 'htmlAndMathml';

/** KaTeX options that are always safe for untrusted documents. */
export function katexSettings(displayMode: boolean, output: MathOutput = 'mathml'): KatexSettings {
  return { displayMode, output, throwOnError: false, trust: false, strict: 'ignore', maxSize: 50, maxExpand: 1000 };
}

/**
 * The deepest group nesting a formula may have (#243). KaTeX parses groups recursively with no
 * limit of its own: `\frac{` nested about 600 levels deep overflows the stack in Node, and about
 * 300 on half the stack, so the depth at which it fails depends on the browser. Real formulas
 * rarely nest more than 15 levels; 100 keeps a wide margin and makes the outcome the same everywhere.
 * The depth is counted from the source; nesting that macros could build while rendering is not seen
 * here, which is why formulas that define macros are refused ({@link texMacro}, #250).
 */
export const MAX_TEX_DEPTH = 100;

/** The positioned message for a formula deeper than {@link MAX_TEX_DEPTH}. */
export const TEX_TOO_DEEP = `formula nests groups more than ${MAX_TEX_DEPTH} levels deep, so it is shown as source`;

/** The warning for a formula that is within the limit now but would pass it for some values. */
export const TEX_MAY_BE_TOO_DEEP = `formula nests groups close to ${MAX_TEX_DEPTH} levels deep; for some values (such as negative numbers) it passes that and is shown as source`;

/** A value whose substitution nests deepest: `{\TextOrMath{-1\times 10^{21}}{\left(…\right)}}` before `^`. */
export const DEEPEST_TEX_VALUE = -1e21;

const isLetter = (c: number): boolean => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);

/**
 * How deeply a formula's groups nest: `{…}`, `\left…\right` and `\begin…\end`. Escaped braces
 * (`\{`) don't count, nor do `\leftarrow` or `\rightarrow`. A `%` comment (to the end of the line)
 * and a `\verb` body are literal text, as in {@link substitute}. Unbalanced closers stop at 0.
 * Linear time.
 */
export function texDepth(tex: string): number {
  let depth = 0, max = 0;
  for (let i = 0; i < tex.length; i++) {
    const ch = tex[i];
    if (ch === '%') {
      const end = tex.indexOf('\n', i);
      if (end < 0) break;
      i = end;
      continue;
    }
    if (ch === '\\') {
      let end = i + 1;
      while (end < tex.length && isLetter(tex.charCodeAt(end))) end++;
      const word = tex.slice(i + 1, end);
      if (word === 'verb') {
        if (tex[end] === '*') end++;
        const delimiter = tex[end];
        const close = delimiter === undefined ? -1 : tex.indexOf(delimiter, end + 1);
        if (close < 0) break;
        i = close;
        continue;
      }
      if (word === 'left' || word === 'begin') max = Math.max(max, ++depth);
      else if (word === 'right' || word === 'end') depth = Math.max(0, depth - 1);
      i = word ? end - 1 : i + 1; // skip the command name, or one escaped character such as \{
      continue;
    }
    if (ch === '{') max = Math.max(max, ++depth);
    else if (ch === '}') depth = Math.max(0, depth - 1);
  }
  return max;
}

/**
 * The TeX commands that define macros (#250). A macro can build nesting or work that the source
 * doesn't show, so {@link texDepth} can't bound it; formulas that define one are refused instead.
 */
export const TEX_MACRO_COMMANDS: readonly string[] = ['def', 'gdef', 'edef', 'xdef', 'let', 'futurelet', 'global', 'newcommand', 'renewcommand', 'providecommand'];
const macroCommands = new Set(TEX_MACRO_COMMANDS);

/** The positioned message for a formula that defines a macro with `\\name`. */
export const texMacroMessage = (name: string): string => name.includes('@')
  ? `formula uses KaTeX's internal command \\${name}; internal commands (with @) aren't supported in ActiveMD math, so it is shown as source`
  : `formula defines a macro with \\${name}; macro definitions aren't supported in ActiveMD math, so it is shown as source`;

/**
 * The first macro-defining command in a formula (`'newcommand'` for `\newcommand`), or undefined. A KaTeX
 * internal command (a name with `@`, such as `\df@tag`) counts too: `\tag{\df@tag}` makes the internal
 * `\gdef\df@tag` refer to itself, which builds unbounded expansion without a visible `\def` (#404 review).
 * Matches whole control words as KaTeX reads them (letters and `@`), so `\definecolor`, `\letter`
 * are not matched, nor is `\\def` (a line break, then text). A `%` comment and a
 * `\verb` body are literal text, as in {@link texDepth}. Linear time.
 */
export function texMacro(tex: string): string | undefined {
  return texCommand(tex, word => macroCommands.has(word) || word.includes('@'));
}

/** Console-writing commands are never handed to KaTeX (#405). */
export function texLogging(tex: string): string | undefined {
  return texCommand(tex, word => word === 'message' || word === 'errmessage' || word === 'show');
}

export const texLoggingMessage = (name: string): string =>
  `formula uses console-writing command \\${name}; logging commands aren't supported in ActiveMD math, so it is shown as source`;

/** Shared whole-control-word scanner; comments and verbatim text never execute commands. */
function texCommand(tex: string, matches: (word: string) => boolean): string | undefined {
  for (let i = 0; i < tex.length; i++) {
    const ch = tex[i];
    if (ch === '%') {
      const end = tex.indexOf('\n', i);
      if (end < 0) break;
      i = end;
      continue;
    }
    if (ch !== '\\') continue;
    let end = i + 1;
    while (end < tex.length && isLetter(tex.charCodeAt(end))) end++;
    if (tex.slice(i + 1, end) === 'verb') {
      if (tex[end] === '*') end++;
      const delimiter = tex[end];
      const close = delimiter === undefined ? -1 : tex.indexOf(delimiter, end + 1);
      if (close < 0) break;
      i = close;
      continue;
    }
    // Outside \verb, KaTeX reads `@` as a letter in a command name.
    while (end < tex.length && (isLetter(tex.charCodeAt(end)) || tex[end] === '@')) end++;
    const word = tex.slice(i + 1, end);
    if (matches(word)) return word;
    i = word ? end - 1 : i + 1;
  }
  return undefined;
}

/**
 * Render TeX with KaTeX and never throw. KaTeX reports parse errors in place itself, but its
 * recursive parser can overflow the stack on very deep nesting (#244). A formula that exceeds
 * {@link MAX_TEX_DEPTH} (#243), defines a macro ({@link texMacro}, #250), or writes to the console
 * ({@link texLogging}, #405) is not handed to KaTeX at all; it and anything KaTeX still throws become the same red error KaTeX
 * shows for a parse error, with the source as text.
 */
export function renderKatex(k: { renderToString(tex: string, options?: KatexSettings): string }, tex: string, displayMode: boolean, output?: MathOutput): string {
  const escape = (text: string): string => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const error = (reason: string): string => `<span class="katex-error" title="${escape(reason)}" style="color:#cc0000">${escape(tex)}</span>`;
  if (texMacro(tex) !== undefined) return error("macro definitions aren't supported in ActiveMD math");
  if (texLogging(tex) !== undefined) return error("logging commands aren't supported in ActiveMD math");
  if (texDepth(tex) > MAX_TEX_DEPTH) return error('the formula is nested too deeply');
  try { return k.renderToString(tex, katexSettings(displayMode, output)); }
  catch (e) { return error(e instanceof RangeError ? 'the formula is nested too deeply' : 'the formula could not be rendered'); }
}
